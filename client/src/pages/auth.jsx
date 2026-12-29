import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { GlassLink, GlassPage, LineField, PillButton, pillClass } from '../components/glass.jsx';
import { LocalMail } from '../components/LocalMail.jsx';
import { Alert, Button, FormError, Loading } from '../components/ui.jsx';
import { api, describeError, endSession, startSession } from '../lib/api.js';
import { formValues, useAction, useLinkToken } from '../lib/hooks.js';
import { brand } from '../brand.js';

const PASSWORD_HINT = 'At least 10 characters.';

export function ResendVerification({ email }) {
  const action = useAction();
  const [sent, setSent] = useState(false);
  const resend = async () => setSent((await action.run(() => api.post('/auth/resend-verification', { email }))).ok);
  return sent ? (
    <>
      <LocalMail to={email} />
      <Alert tone="info">A new verification link is on its way.</Alert>
    </>
  ) : (
    <>
      <FormError error={action.error} />
      <Button variant="secondary" className="w-full" busy={action.busy} onClick={resend}>
        Send a new verification link
      </Button>
    </>
  );
}

export function Register() {
  const action = useAction();
  const [email, setEmail] = useState(null);
  const submit = async (event) => {
    const values = formValues(event);
    if ((await action.run(() => api.post('/auth/register', values))).ok) setEmail(values.email);
  };
  if (email) {
    return (
      <GlassPage title="Check your email" intro={`We sent the next step to ${email}. The link works for 24 hours.`} footer={<GlassLink to="/login">Go to sign in</GlassLink>}>
        <LocalMail to={email} />
        <ResendVerification email={email} />
      </GlassPage>
    );
  }
  return (
    <GlassPage
      title="Create your workspace"
      intro="You will be its first administrator."
      footer={<>Already have an account? <GlassLink to="/login">Sign in</GlassLink></>}
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormError error={action.error} />
        <LineField label="Company name" name="organizationName" autoComplete="organization" error={action.fields.organizationName} />
        <LineField label="Your name" name="name" autoComplete="name" error={action.fields.name} />
        <LineField label="Work email" name="email" type="email" autoComplete="username" error={action.fields.email} />
        <LineField label="Password" name="password" type="password" autoComplete="new-password" hint={PASSWORD_HINT} error={action.fields.password} />
        <PillButton busy={action.busy}>Create workspace</PillButton>
      </form>
    </GlassPage>
  );
}

// Asks for the password as well as the link, so that nobody can register someone else's address and wait for them to click.
export function VerifyEmail() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const action = useAction();
  const submit = async (event) => {
    const values = formValues(event);
    const { ok, result } = await action.run(() => api.post('/auth/verify-email', { ...values, token: token ?? '' }));
    if (!ok) return;
    startSession(result.data);
    navigate('/app', { replace: true });
  };
  const badLink = action.error?.code === 'TOKEN_INVALID' || action.fields.token;
  return (
    <GlassPage title="Verify your email" intro="Enter the password you signed up with to open your workspace." footer={<GlassLink to="/login">Go to sign in</GlassLink>}>
      <form onSubmit={submit} noValidate className="space-y-5">
        {badLink ? <Alert>This link is invalid, expired or already used. Sign in to request a new one.</Alert> : <FormError error={action.error} />}
        <LineField label="Password" name="password" type="password" autoComplete="current-password" error={action.fields.password} />
        <PillButton busy={action.busy}>Verify email</PillButton>
      </form>
    </GlassPage>
  );
}

export function ForgotPassword() {
  const action = useAction();
  const [message, setMessage] = useState(null);
  const [email, setEmail] = useState('');
  const submit = async (event) => {
    const values = formValues(event);
    const { ok, result } = await action.run(() => api.post('/auth/forgot-password', values));
    if (!ok) return;
    setEmail(values.email);
    setMessage(result.data.message);
  };
  return (
    <GlassPage title="Reset your password" intro="We will email you a link to choose a new one." footer={<GlassLink to="/login">Back to sign in</GlassLink>}>
      {message ? (
        <>
          <LocalMail to={email} />
          <Alert tone="info">{message}</Alert>
        </>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-5">
          <FormError error={action.error} />
          <LineField label="Email" name="email" type="email" autoComplete="username" error={action.fields.email} />
          <PillButton busy={action.busy}>Send reset link</PillButton>
        </form>
      )}
    </GlassPage>
  );
}

export function ResetPassword() {
  const token = useLinkToken();
  const action = useAction();
  const [done, setDone] = useState(false);
  const submit = async (event) => {
    const values = formValues(event);
    const { ok } = await action.run(() => api.post('/auth/reset-password', { ...values, token: token ?? '' }));
    if (ok) {
      endSession();
      setDone(true);
    }
  };
  return (
    <GlassPage
      title={done ? 'Password changed' : 'Choose a new password'}
      intro={done ? 'Every existing session was signed out.' : undefined}
      footer={!done && <GlassLink to="/forgot-password">Request a new link</GlassLink>}
    >
      {done ? (
        <Link to="/login" className={pillClass}>
          Sign in
        </Link>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-5">
          <FormError error={action.error} />
          {action.fields.token && <Alert>This link is not valid. Request a new one.</Alert>}
          <LineField label="New password" name="password" type="password" autoComplete="new-password" hint={PASSWORD_HINT} error={action.fields.password} />
          <PillButton busy={action.busy}>Change password</PillButton>
        </form>
      )}
    </GlassPage>
  );
}

export function AcceptInvite() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const action = useAction();
  const [lookup, setLookup] = useState({ invite: null, error: null });
  const [needsCode, setNeedsCode] = useState(false);

  useEffect(() => {
    api
      .post('/invitations/lookup', { token: token ?? '' })
      .then(({ data }) => setLookup({ invite: data, error: null }))
      .catch((err) => setLookup({ invite: null, error: describeError(err) }));
  }, [token]);

  const submit = async (event) => {
    const values = formValues(event);
    const { ok, result } = await action.run(() => api.post('/invitations/accept', { ...values, token }));
    if (ok && result.data.secondStep) setNeedsCode(true);
    else if (ok) {
      startSession(result.data);
      navigate('/app', { replace: true });
    }
  };

  const { invite, error } = lookup;
  if (error) {
    return (
      <GlassPage title="Invitation not available" footer={<GlassLink to="/login">Go to sign in</GlassLink>}>
        <Alert>{error.fields.token ? 'This invitation link is not valid. Ask for a new one.' : error.message}</Alert>
      </GlassPage>
    );
  }
  if (!invite) {
    return (
      <GlassPage title="Your invitation">
        <Loading label="Checking your invitation" />
      </GlassPage>
    );
  }
  return (
    <GlassPage title={`Join ${invite.organizationName}`} intro={invite.hasAccount ? `Enter your ${brand.name} password for ${invite.email}.` : `Set up your account for ${invite.email}.`}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormError error={action.error} />
        <input type="hidden" autoComplete="username" value={invite.email} readOnly />
        {!invite.hasAccount && <LineField label="Your name" name="name" autoComplete="name" error={action.fields.name} />}
        <LineField
          label="Password"
          name="password"
          type="password"
          autoComplete={invite.hasAccount ? 'current-password' : 'new-password'}
          hint={invite.hasAccount ? undefined : PASSWORD_HINT}
          error={action.fields.password}
        />
        {needsCode && <LineField label="Code from your authenticator app" name="code" autoComplete="one-time-code" autoFocus error={action.fields.code} />}
        <PillButton busy={action.busy}>Join workspace</PillButton>
      </form>
    </GlassPage>
  );
}
