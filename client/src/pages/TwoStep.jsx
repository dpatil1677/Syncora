import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { encode } from 'uqr';
import { Alert, Badge, Button, Field, FormError, FormModal, Modal, Panel } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formValues, useAction } from '../lib/hooks.js';
import { profileChanged, useSession } from '../lib/store.js';
import { brand } from '../brand.js';

function QrCode({ text }) {
  const { data, size } = encode(text, { border: 2 });
  const path = data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  return (
    <svg role="img" aria-label="QR code for your authenticator app" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="mx-auto size-48 rounded-xl border border-line bg-white">
      <path d={path} fill="#000" />
    </svg>
  );
}

function RecoveryCodes({ codes, onClose }) {
  const [saved, setSaved] = useState(false);
  const file = `${brand.name} recovery codes\r\nEach works once, in place of a code from your app.\r\n\r\n${codes.join('\r\n')}\r\n`;
  return (
    <Modal title="Save your recovery codes" onClose={() => saved && onClose()}>
      <div className="space-y-4 text-sm">
        <p>Two-step verification is on. If you lose your phone, each of these codes signs you in once. They are not shown again.</p>
        <ul className="grid grid-cols-2 gap-2 rounded-xl bg-paper p-4 font-mono">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <a className="inline-block font-semibold text-accent hover:underline" download="syncora-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(file)}`}>
          Download as a file
        </a>
        <label className="flex min-h-10 items-center gap-2">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I saved these codes somewhere safe
        </label>
        <div className="flex justify-end">
          <Button disabled={!saved} onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Setup({ onClose, onEnabled }) {
  const action = useAction();
  const [setup, setSetup] = useState(null);
  const submit = async (event) => {
    const values = formValues(event);
    if (!setup) {
      const { ok, result } = await action.run(() => api.post('/auth/two-step/setup', values));
      if (ok) setSetup(result.data);
    } else {
      const { ok, result } = await action.run(() => api.post('/auth/two-step/enable', values));
      if (ok) onEnabled(result.data.recoveryCodes);
    }
  };
  return (
    <Modal title="Set up two-step verification" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4 text-sm">
        <FormError error={action.error} />
        {setup ? (
          <>
            <p>Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password.</p>
            <QrCode text={setup.uri} />
            <details>
              <summary className="cursor-pointer font-medium text-accent">I cannot scan it</summary>
              <p className="mt-2">Enter this key in the app, as a time-based key:</p>
              <p className="mt-1 font-mono break-all">{setup.secret.match(/.{1,4}/g).join(' ')}</p>
            </details>
            <Field key="code" label="Code from the app" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus error={action.fields.code} />
          </>
        ) : (
          <>
            <p>You will need an authenticator app on your phone. After this, signing in asks for your password and a code from the app.</p>
            <Field key="password" label="Your password" name="password" type="password" autoComplete="current-password" error={action.fields.password} />
          </>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={action.busy}>
            {setup ? 'Turn on' : 'Continue'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function TwoStep({ onChanged }) {
  const { user, organization } = useSession();
  const dispatch = useDispatch();
  const [dialog, setDialog] = useState(null);
  const [codes, setCodes] = useState(null);
  const change = (twoStep) => {
    dispatch(profileChanged({ twoStep }));
    setDialog(null);
    onChanged();
  };
  const required = organization?.settings.requireTwoStep;
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-lg font-semibold">Two-step verification</h2>
      {required && !user.twoStep && (
        <div className="mb-3">
          <Alert>{organization.name} requires two-step verification. Turn it on to open the workspace.</Alert>
        </div>
      )}
      <Panel className="flex flex-wrap items-center justify-between gap-4 p-5 text-sm">
        <div className="max-w-prose">
          <p className="mb-1">{user.twoStep ? <Badge tone="good">On</Badge> : <Badge>Off</Badge>}</p>
          <p className="text-muted">Asks for a code from your phone after your password, so a stolen password alone cannot open your account.</p>
        </div>
        {user.twoStep ? (
          <Button variant="secondary" onClick={() => setDialog('off')}>
            Turn off
          </Button>
        ) : (
          <Button onClick={() => setDialog('setup')}>Turn on</Button>
        )}
      </Panel>
      {dialog === 'setup' && (
        <Setup
          onClose={() => setDialog(null)}
          onEnabled={(list) => {
            setCodes(list);
            setDialog(null);
          }}
        />
      )}
      {codes && (
        <RecoveryCodes
          codes={codes}
          onClose={() => {
            setCodes(null);
            change(true);
          }}
        />
      )}
      {dialog === 'off' && (
        <FormModal title="Turn off two-step verification?" submitLabel="Turn off" onClose={() => setDialog(null)} onSubmit={(values) => api.post('/auth/two-step/disable', values)} onDone={() => change(false)}>
          {(errors) => (
            <>
              <p className="text-sm text-muted">
                Your password alone will open your account.
                {required && ` ${organization.name} requires it, so you cannot open that workspace until you turn it on again.`}
              </p>
              <Field label="Your password" name="password" type="password" autoComplete="current-password" error={errors.password} />
              <Field label="Code from your app, or a recovery code" name="code" autoComplete="one-time-code" error={errors.code} />
            </>
          )}
        </FormModal>
      )}
    </section>
  );
}
