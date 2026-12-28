import { useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { signOut } from '../components/AppShell.jsx';
import { Alert, Badge, Button, Field, FormError, PageHeader, Panel, Resource } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formatDate, formValues, useAction, useResource } from '../lib/hooks.js';
import { profileChanged, useSession } from '../lib/store.js';
import { TwoStep } from './TwoStep.jsx';

function describeDevice(ua = '') {
  const browser = [['Edg/', 'Edge'], ['Firefox/', 'Firefox'], ['Chrome/', 'Chrome'], ['Safari/', 'Safari']].find(([k]) => ua.includes(k))?.[1];
  const os = [['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Mac OS X', 'macOS'], ['Windows', 'Windows'], ['Linux', 'Linux']].find(([k]) => ua.includes(k))?.[1];
  return [browser, os].filter(Boolean).join(' on ') || 'Unknown device';
}

function Profile() {
  const { user } = useSession();
  const dispatch = useDispatch();
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const submit = async (event) => {
    setSaved(false);
    const values = formValues(event);
    const { ok, result } = await action.run(() => api.patch('/auth/profile', values));
    if (ok) {
      dispatch(profileChanged(result.data));
      setSaved(true);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <h2 className="font-semibold">Profile</h2>
      <FormError error={action.error} />
      {saved && <Alert tone="info">Profile saved.</Alert>}
      <Field label="Name" name="name" autoComplete="name" defaultValue={user.name} error={action.fields.name} />
      <Field label="Email" value={user.email} disabled readOnly />
      <Button type="submit" busy={action.busy}>
        Save profile
      </Button>
    </form>
  );
}

function Password({ onChanged }) {
  const { user } = useSession();
  const form = useRef(null);
  const action = useAction();
  const [message, setMessage] = useState(null);
  const submit = async (event) => {
    setMessage(null);
    const values = formValues(event);
    const { ok, result } = await action.run(() => api.post('/auth/change-password', values));
    if (ok) {
      form.current.reset();
      setMessage(result.data.message);
      onChanged();
    }
  };
  return (
    <form ref={form} onSubmit={submit} noValidate className="space-y-4">
      <h2 className="font-semibold">Password</h2>
      <FormError error={action.error} />
      <Alert tone="info">{message}</Alert>
      <input type="hidden" autoComplete="username" value={user.email} readOnly />
      <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" error={action.fields.currentPassword} />
      <Field label="New password" name="newPassword" type="password" autoComplete="new-password" hint="At least 10 characters." error={action.fields.newPassword} />
      <Button type="submit" busy={action.busy}>
        Change password
      </Button>
    </form>
  );
}

export default function Account() {
  const sessions = useResource('/auth/sessions');
  const action = useAction();
  const end = async (id) => {
    if ((await action.run(() => api.delete(`/auth/sessions/${id}`))).ok) sessions.reload();
  };
  return (
    <>
      <PageHeader title="Your account" />
      <Panel className="grid gap-8 p-5 sm:p-6 md:grid-cols-2">
        <Profile />
        <Password onChanged={sessions.reload} />
      </Panel>
      <TwoStep onChanged={sessions.reload} />
      <section className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Where you are signed in</h2>
        <FormError error={action.error} />
        <Panel>
          <Resource of={sessions}>
            {({ items }) => (
              <ul className="divide-y divide-line">
                {items.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                    <div>
                      <p className="flex items-center gap-2 font-medium">
                        {describeDevice(s.userAgent)}
                        {s.current && <Badge tone="good">This device</Badge>}
                      </p>
                      <p className="text-muted">
                        Last active {formatDate(s.lastUsedAt, undefined, true)}
                        {s.ip && ` from ${s.ip}`}
                      </p>
                    </div>
                    <Button variant="secondary" disabled={action.busy} onClick={() => (s.current ? signOut() : end(s.id))}>
                      Sign out
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Resource>
        </Panel>
      </section>
    </>
  );
}
