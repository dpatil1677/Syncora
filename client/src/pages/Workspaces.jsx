import { useNavigate } from 'react-router';
import { Badge, Button, Empty, Field, FormError, PageHeader, Panel } from '../components/ui.jsx';
import { api, startSession } from '../lib/api.js';
import { formValues, useAction } from '../lib/hooks.js';
import { useSession } from '../lib/store.js';
import { brand } from '../brand.js';

export default function Workspaces() {
  const { workspaces, organization } = useSession();
  const navigate = useNavigate();
  const opening = useAction();
  const creating = useAction();

  const open = async (organizationId, action = opening) => {
    const { ok, result } = await action.run(() => api.post('/auth/switch-organization', { organizationId }));
    if (ok) {
      startSession(result.data);
      navigate('/app');
    }
  };
  const create = async (event) => {
    const values = formValues(event);
    const { ok, result } = await creating.run(() => api.post('/organizations', values));
    if (ok) await open(result.data.organization.id, creating);
  };

  return (
    <>
      <PageHeader title="Workspaces" description="Each workspace keeps its people and records separate." />
      <FormError error={opening.error} />
      <Panel className="divide-y divide-line">
        {workspaces.length === 0 && <Empty title="You are not in a workspace">Create one below, or ask an administrator for an invitation.</Empty>}
        {workspaces.map((w) => (
          <div key={w.id} className="flex items-center justify-between gap-4 p-4">
            <div>
              <p className="text-sm font-semibold">{w.name}</p>
              <p className="text-sm text-muted">{w.role}</p>
            </div>
            {w.status === 'suspended' ? (
              <Badge tone="bad">Suspended, contact {brand.name} support</Badge>
            ) : (
              <Button variant="secondary" disabled={opening.busy} aria-label={`Open ${w.name}`} onClick={() => (w.id === organization?.id ? navigate('/app') : open(w.id))}>
                Open
              </Button>
            )}
          </div>
        ))}
      </Panel>
      <section className="mt-8 max-w-md">
        <h2 className="mb-3 text-lg font-semibold">Create another workspace</h2>
        <form onSubmit={create} noValidate className="space-y-4">
          <FormError error={creating.error} />
          <Field label="Company name" name="name" error={creating.fields.name} />
          <Button type="submit" busy={creating.busy}>
            Create workspace
          </Button>
        </form>
      </section>
    </>
  );
}
