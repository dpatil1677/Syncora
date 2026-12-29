import { Check } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { GlassLink, GlassPage, LineField, PillButton } from '../components/glass.jsx';
import { Alert, FormError } from '../components/ui.jsx';
import { api, startSession } from '../lib/api.js';
import { formValues, useAction } from '../lib/hooks.js';
import { ResendVerification } from './auth.jsx';
import { brand } from '../brand.js';

const GoogleMark = () => (
  <svg aria-hidden viewBox="0 0 48 48" className="size-6">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
const FacebookMark = () => (
  <svg aria-hidden viewBox="0 0 24 24" className="size-6">
    <circle cx="12" cy="12" r="12" fill="#3b5998" />
    <path fill="#fff" d="M13.3 19v-6.2h2.1l.3-2.5h-2.4V8.8c0-.7.2-1.2 1.2-1.2h1.3V5.4c-.2 0-1-.1-1.9-.1-1.9 0-3.1 1.1-3.1 3.2v1.8H8.7v2.5h2.1V19z" />
  </svg>
);

const NOT_READY = ' sign-in is not available yet. Use your email and password.';
/** Why the server sent someone back from Google. */
const GOOGLE_PROBLEMS = {
  unavailable: `Google${NOT_READY}`,
  cancelled: 'Google sign-in was cancelled.',
  no_account: `No verified ${brand.name} account uses that Google address. Sign up first, or accept your invitation.`,
  use_password: 'That Google account cannot be used for this address. Sign in with your password.',
  two_step: 'This account uses two-step verification. Sign in with your password and code.',
  failed: 'Google sign-in did not work. Please try again.',
};
const roundButton = 'flex size-11 items-center justify-center rounded-full bg-white shadow-sm transition-transform hover:scale-105';

export function Login() {
  const action = useAction();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [remember, setRemember] = useState(true);
  const [notice, setNotice] = useState(() => {
    const code = params.get('google');
    return code && (GOOGLE_PROBLEMS[code] ?? GOOGLE_PROBLEMS.failed);
  });
  // The password step, kept in memory while the code is asked for.
  const [first, setFirst] = useState(null);
  const submit = async (event) => {
    const values = { ...first, ...formValues(event) };
    setEmail(values.email);
    setNotice(null);
    const { ok, result } = await action.run(() => api.post('/auth/login', { ...values, remember }));
    if (!ok) return;
    if (result.data.secondStep) setFirst(values);
    else startSession(result.data);
  };

  if (first) {
    return (
      <GlassPage title="One more step" intro="Enter the code from your authenticator app, or one of your recovery codes.">
        <form key="code" onSubmit={submit} noValidate className="space-y-5">
          <FormError error={action.error} />
          <LineField label="Code" name="code" autoComplete="one-time-code" autoCapitalize="none" maxLength={20} autoFocus error={action.fields.code} />
          <PillButton busy={action.busy}>Sign in</PillButton>
        </form>
        <button
          type="button"
          onClick={() => {
            setFirst(null);
            action.clear();
          }}
          className="mx-auto mt-5 block text-sm font-medium underline-offset-4 hover:underline"
        >
          Back
        </button>
      </GlassPage>
    );
  }

  return (
    <GlassPage
      title="Hi there!"
      intro={
        <span className="font-light uppercase">
          Please <strong className="font-semibold">login</strong> to continue
        </span>
      }
    >
      <form onSubmit={submit} noValidate>
        <div className="space-y-3 not-empty:mb-5">
          {notice && <Alert>{notice}</Alert>}
          <FormError error={action.error} />
          {action.error?.code === 'EMAIL_NOT_VERIFIED' && <ResendVerification email={email} />}
        </div>
        <div className="space-y-5">
          <LineField label="Email" name="email" type="email" autoComplete="username" error={action.fields.email} />
          <LineField label="Password" name="password" type="password" autoComplete="current-password" error={action.fields.password} />
        </div>

        <div className="mt-2 mb-6 flex flex-wrap items-center justify-between gap-x-4 text-sm">
          <label className="flex cursor-pointer items-center gap-2 py-1.5">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="peer sr-only" />
            <span className="flex size-4.5 items-center justify-center rounded-full border border-black text-transparent peer-checked:bg-black peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
              <Check aria-hidden className="size-3" strokeWidth={3.5} />
            </span>
            Remember me
          </label>
          <Link to="/forgot-password" className="py-1.5 hover:underline">
            Forgot password?
          </Link>
        </div>
        <PillButton busy={action.busy}>Sign in</PillButton>
      </form>

      <p className="mt-5 text-center text-sm">
        New member? <GlassLink to="/register">Sign up!</GlassLink>
      </p>

      <p className="mt-5 text-center text-sm font-medium">Sign in with</p>
      <div className="mt-3 flex justify-center gap-3">
        {/* A page visit, not an API call: the server sends the browser on to Google. */}
        <a href={`/api/auth/google?remember=${remember ? 1 : 0}`} aria-label="Sign in with Google" className={roundButton}>
          <GoogleMark />
        </a>
        {/* Not connected: Facebook needs its own app and server callback. */}
        <button type="button" aria-label="Sign in with Facebook" onClick={() => setNotice(`Facebook${NOT_READY}`)} className={roundButton}>
          <FacebookMark />
        </button>
      </div>
    </GlassPage>
  );
}
