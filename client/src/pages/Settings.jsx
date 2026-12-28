import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Alert, Button, Field, FormError, PageHeader, Panel } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formValues, useAction } from '../lib/hooks.js';
import { organizationChanged, useSession } from '../lib/store.js';

const WEEKDAYS = { 1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday', 0: 'Sunday' };
const withCurrent = (values, current) => (values.includes(current) ? values : [current, ...values]);

export default function Settings() {
  const { organization: org } = useSession();
  const dispatch = useDispatch();
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const timezones = withCurrent(Intl.supportedValuesOf('timeZone'), org.settings.timezone);
  const currencies = withCurrent(Intl.supportedValuesOf('currency'), org.settings.currency);
  const names = new Intl.DisplayNames(undefined, { type: 'currency' });

  const submit = async (event) => {
    setSaved(false);
    const workingDays = new FormData(event.currentTarget).getAll('workingDays').map(Number);
    const { name, logoUrl, timezone, currency, workingDays: _, requireTwoStep, ...contact } = formValues(event);
    const body = { name, logoUrl, contact, settings: { timezone, currency, workingDays, requireTwoStep: requireTwoStep === 'on' } };
    const { ok, result } = await action.run(() => api.put('/organizations/current', body));
    if (ok) {
      dispatch(organizationChanged(result.data.organization));
      setSaved(true);
    }
  };
  const { fields } = action;
  return (
    <>
      <PageHeader title="Settings" description="Company details used across this workspace." />
      <Panel className="p-5 sm:p-6">
        <form onSubmit={submit} noValidate className="space-y-5">
          <FormError error={action.error} />
          {saved && <Alert tone="info">Settings saved.</Alert>}
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Company name" name="name" defaultValue={org.name} error={fields.name} />
            <Field label="Logo address" name="logoUrl" type="url" defaultValue={org.logoUrl} placeholder="https://" hint="Link to an image you already host." error={fields.logoUrl} />
            <Field label="Contact email" name="email" type="email" defaultValue={org.contact.email} error={fields['contact.email']} />
            <Field label="Phone" name="phone" type="tel" defaultValue={org.contact.phone} error={fields['contact.phone']} />
            <Field label="Website" name="website" type="url" defaultValue={org.contact.website} placeholder="https://" error={fields['contact.website']} />
            <Field label="Address" name="address" defaultValue={org.contact.address} error={fields['contact.address']} />
            <Field as="select" label="Time zone" name="timezone" defaultValue={org.settings.timezone} error={fields['settings.timezone']}>
              {timezones.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Field>
            <Field as="select" label="Currency" name="currency" defaultValue={org.settings.currency} error={fields['settings.currency']}>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c} ({names.of(c)})
                </option>
              ))}
            </Field>
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">Working days</legend>
            <div className="flex flex-wrap gap-x-5">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                <label key={day} className="flex min-h-10 items-center gap-2 text-sm">
                  <input type="checkbox" name="workingDays" value={day} defaultChecked={org.settings.workingDays.includes(day)} />
                  {WEEKDAYS[day]}
                </label>
              ))}
            </div>
            <p className={fields['settings.workingDays'] ? 'text-sm text-danger' : 'text-sm text-muted'}>
              {fields['settings.workingDays'] ?? 'Used to count leave and attendance. Leave that was already requested keeps its count. HR sets holidays on the Leave page.'}
            </p>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">Security</legend>
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" name="requireTwoStep" defaultChecked={org.settings.requireTwoStep} />
              Require two-step verification for everyone in this workspace
            </label>
            <p className="text-sm text-muted">People without it are asked to turn it on before they can continue. Turn it on for your own account first.</p>
          </fieldset>
          <Button type="submit" busy={action.busy}>
            Save settings
          </Button>
        </form>
      </Panel>
    </>
  );
}
