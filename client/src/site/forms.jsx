import { CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { brand } from '../brand.js';
import { Button, buttonClass, Field, FormError } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { useSession } from '../lib/store.js';
import { features, plans } from './content.js';
import { DemoLink, Intro, Shot, Ticks, usePage, Wrap } from './parts.jsx';

/** Posts a request and swaps the form for a confirmation. */
function RequestForm({ kind, submitLabel, extra, done, children }) {
  const action = useAction();
  const [sent, setSent] = useState(null);
  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = { ...Object.fromEntries(form), kind, ...extra?.(form) };
    if ((await action.run(() => api.post('/enquiries', values))).ok) setSent(values);
  };
  if (sent) {
    return (
      <div role="status" className="animate-rise rounded-3xl border border-line bg-white p-8 shadow-card">
        <CircleCheck aria-hidden className="size-10 text-accent" />
        <h2 className="mt-4 text-2xl font-semibold">{done.title}</h2>
        <p className="mt-2 text-muted">{done.text(sent)}</p>
      </div>
    );
  }
  const { fields } = action;
  return (
    <form onSubmit={submit} noValidate className="space-y-5 rounded-3xl border border-line bg-white p-6 shadow-card sm:p-8">
      <FormError error={action.error} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Your name" name="name" autoComplete="name" error={fields.name} />
        <Field label="Company" name="company" autoComplete="organization" error={fields.company} />
        <Field label="Work email" name="email" type="email" autoComplete="email" error={fields.email} />
        <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" error={fields.phone} />
      </div>
      {children(fields)}
      {/* Off screen for people. Programs that fill in every field give themselves away here. */}
      <div aria-hidden className="absolute -left-[999rem]">
        <input name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <Button type="submit" busy={action.busy} className="min-h-12 w-full px-6 sm:w-auto">{submitLabel}</Button>
      <p className="text-sm text-muted">We use these details only to answer your request.</p>
    </form>
  );
}

const isoDay = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const TIMES = { morning: 'Morning, 9 to 12', afternoon: 'Afternoon, 12 to 4', evening: 'Evening, 4 to 7' };
const readable = (day) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export function ScheduleDemo() {
  usePage('Schedule a demo', `Choose a day and see ${brand.name} with someone who can answer your questions.`);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <>
      <Intro title="Schedule a demo">Tell us what you want to see and when it suits you. We will confirm the exact time by email.</Intro>
      <Wrap className="grid items-start gap-12 py-14 lg:grid-cols-[1.5fr_1fr]">
        <RequestForm
          kind="demo"
          submitLabel="Request demo"
          extra={(form) => ({ interests: form.getAll('interests'), timezone })}
          done={{
            title: 'Your request has arrived',
            text: (v) => `You asked for ${readable(v.preferredDate)}, in the ${v.preferredTime}. We will write to ${v.email} to confirm the exact time.`,
          }}
        >
          {(fields) => (
            <>
              <Field as="select" label="Team size" name="teamSize" defaultValue="" error={fields.teamSize}>
                <option value="" disabled>Choose</option>
                {['1-10', '11-50', '51-200', '200+'].map((size) => <option key={size} value={size}>{size.replace('-', ' to ').replace('200+', 'More than 200')} people</option>)}
              </Field>
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">What would you like to see? (optional)</legend>
                <div className="grid gap-x-5 sm:grid-cols-2">
                  {features.map((f) => (
                    <label key={f.slug} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                      <input type="checkbox" name="interests" value={f.slug} />
                      {f.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Preferred day" name="preferredDate" type="date" min={isoDay(1)} max={isoDay(90)} error={fields.preferredDate} />
                <Field as="select" label="Time of day" name="preferredTime" defaultValue="" error={fields.preferredTime} hint={`Your time zone: ${timezone.replaceAll('_', ' ')}`}>
                  <option value="" disabled>Choose</option>
                  {Object.entries(TIMES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </Field>
              </div>
              <Field as="textarea" rows={4} label="Anything we should prepare? (optional)" name="message" maxLength={2000} error={fields.message} />
            </>
          )}
        </RequestForm>
        <aside>
          <h2 className="mb-4 text-xl font-semibold">What to expect</h2>
          <Ticks items={['A look at the parts you choose', 'Answers about your own way of working', 'A clear “no” where something is missing']} />
          <p className="mt-8 text-muted">Prefer to look around alone? <Link to="/free-trial" className="font-semibold text-accent underline underline-offset-4">Start a free trial</Link>.</p>
        </aside>
      </Wrap>
    </>
  );
}

export function Contact() {
  usePage('Contact', `Send a message to the ${brand.name} team.`);
  const [params] = useSearchParams();
  const plan = plans.find((p) => p.slug === params.get('plan'));
  return (
    <>
      <Intro title={plan ? `Get a price for ${plan.name}` : 'Contact us'}>
        {plan ? 'Tell us a little about your team and we will reply by email.' : 'Ask about features, prices or moving your data. We reply by email.'}
      </Intro>
      <Wrap className="grid items-start gap-12 py-14 lg:grid-cols-[1.5fr_1fr]">
        <RequestForm kind="contact" submitLabel="Send message" done={{ title: 'Your message has arrived', text: (v) => `We will reply to ${v.email}.` }}>
          {(fields) => (
            <Field
              as="textarea"
              rows={6}
              label="Message"
              name="message"
              maxLength={2000}
              defaultValue={plan ? `Please send me a price for the ${plan.name} plan (${plan.team.toLowerCase()}).` : ''}
              error={fields.message}
            />
          )}
        </RequestForm>
        <aside className="space-y-8">
          {(brand.email || brand.phone) && (
            <div>
              <h2 className="mb-2 text-xl font-semibold">Reach us directly</h2>
              {brand.email && <a href={`mailto:${brand.email}`} className="flex min-h-10 items-center text-accent underline underline-offset-4">{brand.email}</a>}
              {brand.phone && <a href={`tel:${brand.phone.replace(/[^+\d]/g, '')}`} className="flex min-h-10 items-center text-accent underline underline-offset-4">{brand.phone}</a>}
            </div>
          )}
          <div>
            <h2 className="mb-2 text-xl font-semibold">Want to see it first?</h2>
            <p className="mb-4 text-muted">Pick a day and we will show you the parts you care about.</p>
            <DemoLink />
          </div>
          <div>
            <h2 className="mb-2 text-xl font-semibold">Already a customer?</h2>
            <p className="text-muted">Mention your workspace name so we can help sooner. Never send us your password.</p>
          </div>
        </aside>
      </Wrap>
    </>
  );
}

export function FreeTrial() {
  usePage('Start free trial', `Create a ${brand.name} workspace. No card needed.`);
  const signedIn = useSession().status === 'signedIn';
  const steps = [
    ['Create your workspace', 'Enter your company name and work email, and choose a password.'],
    ['Confirm your email', 'Open the link we send you. It works for 24 hours.'],
    ['Invite your team', 'Give each person a role, so they see only what they need.'],
  ];
  return (
    <>
      <Intro
        title="Try it with your own team"
        actions={
          <>
            <Link to={signedIn ? '/app' : '/register'} className={buttonClass('primary', 'min-h-12 px-5.5')}>{signedIn ? 'Open workspace' : 'Create your workspace'}</Link>
            <DemoLink />
          </>
        }
      >
        Every module is included, and you do not need a card.
      </Intro>
      <Wrap className="grid items-center gap-12 py-16 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <h2 className="mb-6 text-2xl font-semibold tracking-tight">Three steps to start</h2>
          <ol className="space-y-6">
            {steps.map(([title, text], i) => (
              <li key={title} className="flex gap-4">
                <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-accent font-semibold text-white">{i + 1}</span>
                <div>
                  <h3 className="font-semibold">{title}</h3>
                  <p className="mt-1 text-muted">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <Shot name="dashboard" alt="The dashboard of a workspace with sample data" />
      </Wrap>
    </>
  );
}
