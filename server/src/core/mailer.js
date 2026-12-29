import nodemailer from 'nodemailer';
import { APP_NAME } from '../config/brand.js';
import { env, isProduction } from '../config/env.js';
import { log } from './logger.js';

/** Messages captured in tests. */
export const outbox = [];

/** The latest emails on a developer's own computer, which has no mail server. Null everywhere else. */
export const localMail = keepsMailLocally(env) ? [] : null;
export function keepsMailLocally({ NODE_ENV, SMTP_URL, APP_URL }) {
  return NODE_ENV === 'development' && !SMTP_URL && new URL(APP_URL).hostname === 'localhost';
}

/** Connection settings from a URL such as smtps://user:password@host:465. */
export function smtpOptions(address, requireTLS) {
  const url = new URL(address);
  const secure = url.protocol === 'smtps:';
  return {
    host: url.hostname,
    port: Number(url.port) || (secure ? 465 : 587),
    secure,
    // Never send the password or a letter unencrypted, even if the server offers no TLS.
    requireTLS: requireTLS && !secure,
    ...(url.username && { auth: { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } }),
    // The defaults wait for minutes, while someone is looking at a spinner.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  };
}
const transport = env.SMTP_URL ? nodemailer.createTransport(smtpOptions(env.SMTP_URL, isProduction)) : null;

/** Connects and signs in to the mail server without sending anything. Rejects when that fails. */
export const verifyMail = () => transport.verify();

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Resolves to whether the mail server accepted the message. Never rejects. */
async function send({ to, subject, text, action, replyTo, attachments }) {
  // Tokens go in the URL fragment, which browsers never send to servers or in Referer.
  const url = action ? `${env.APP_URL}${action.path}${action.token ? `#token=${action.token}` : ''}` : null;
  const message = {
    from: env.MAIL_FROM,
    to,
    replyTo,
    attachments,
    subject: (env.APP_STAGE === 'staging' ? `[Staging] ${subject}` : subject).replace(/[\r\n]+/g, ' '),
    text: url ? `${text}\n\n${action.label}: ${url}\n` : text,
    html: `<p>${escapeHtml(text).replaceAll('\n', '<br>')}</p>${url ? `<p><a href="${url}">${escapeHtml(action.label)}</a></p>` : ''}`,
  };
  if (env.NODE_ENV === 'test') {
    outbox.push({ ...message, token: action?.token });
  } else if (transport) {
    try {
      await transport.sendMail(message);
    } catch (err) {
      log.error('Email delivery failed', { reason: err.message });
      return false;
    }
  } else {
    localMail?.unshift({ to, subject: message.subject, label: action?.label, url });
    if (localMail) localMail.length = Math.min(localMail.length, 20);
    console.log(`\n--- email (not sent, SMTP_URL is empty) ---\nTo: ${to}\nSubject: ${message.subject}\n\n${message.text}${attachments ? `\n[attached: ${attachments.map((a) => a.filename).join(', ')}]\n` : ''}---\n`);
  }
  return true;
}

// Account emails are not awaited by their callers, so response time does not reveal
// whether an account exists.

export const sendVerification = (user, token) =>
  send({
    to: user.email,
    subject: `Verify your email for ${APP_NAME}`,
    text: `Hi ${user.name}, confirm this address to activate your workspace. The link expires in 24 hours.`,
    action: { label: 'Verify email', path: '/verify-email', token },
  });

export const sendAccountExists = (user) =>
  send({
    to: user.email,
    subject: `You already have a ${APP_NAME} account`,
    text: `Hi ${user.name}, someone tried to register with this address. You already have an account. Sign in to create another workspace. If this was not you, ignore this email.`,
    action: { label: 'Sign in', path: '/login' },
  });

export const sendPasswordReset = (user, token) =>
  send({
    to: user.email,
    subject: `Reset your ${APP_NAME} password`,
    text: `Hi ${user.name}, use this link to choose a new password. It works once and expires in 1 hour. If you did not ask for it, ignore this email.`,
    action: { label: 'Reset password', path: '/reset-password', token },
  });

/** Tells the owner, in case it was not them. */
export const sendTwoStepChanged = (user, on) =>
  send({
    to: user.email,
    subject: `Two-step verification is ${on ? 'on' : 'off'}`,
    text: `Hi ${user.name}, two-step verification was just turned ${on ? 'on' : 'off'} for your ${APP_NAME} account. If this was not you, reset your password now and tell your administrator.`,
    action: { label: 'Reset password', path: '/forgot-password' },
  });

/** Tells the sales inbox about a request from the public site. Replies go to the person who asked. */
export const sendEnquiry = ({ kind, email, company, lines }) =>
  send({
    to: env.SALES_EMAIL,
    replyTo: email,
    subject: `${kind === 'demo' ? 'Demo request' : 'Message'} from ${company}`,
    text: lines.join('\n'),
    action: { label: 'Open requests', path: '/platform' },
  });

export const sendTest = (to) =>
  send({ to, subject: `${APP_NAME} email works`, text: `This message was sent by the ${APP_NAME} setup check for ${env.APP_URL}.` });

export const sendInvitation = ({ email, organizationName, inviterName, token }) =>
  send({
    to: email,
    subject: `Join ${organizationName} on ${APP_NAME}`,
    text: `${inviterName} invited you to join ${organizationName}. The invitation expires in 7 days.`,
    action: { label: 'Accept invitation', path: '/accept-invite', token },
  });

export const sendOffer = ({ designation, replyBy, ...rest }) =>
  sendDocument({
    ...rest,
    subject: 'Offer letter',
    text: `${rest.organizationName} is pleased to offer you the position of ${designation}. Please reply by ${replyBy}.`,
  });

const sendDocument = ({ to, replyTo, organizationName, subject, text, number, pdf }) =>
  send({
    to,
    replyTo,
    subject: `${subject} ${number} from ${organizationName}`,
    text: `${text} The details are in the attached PDF. Reply to this email with any questions.`,
    attachments: [{ filename: `${number}.pdf`, content: pdf, contentType: 'application/pdf' }],
  });

export const sendQuotation = ({ total, validUntil, ...rest }) =>
  sendDocument({
    ...rest,
    subject: 'Quotation',
    text: `${rest.organizationName} sent you quotation ${rest.number} for ${total}, valid until ${validUntil}.`,
  });

export const sendInvoice = ({ balance, dueDate, ...rest }) =>
  sendDocument({
    ...rest,
    subject: 'Invoice',
    text: `${rest.organizationName} sent you invoice ${rest.number}. ${balance} is due by ${dueDate}.`,
  });
