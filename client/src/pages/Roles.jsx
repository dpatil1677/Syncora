import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, ConfirmModal, Field, FormError, Modal, PageHeader, Panel, Resource } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formValues, useAction, useResource } from '../lib/hooks.js';
import { useCan, useSession } from '../lib/store.js';

function RoleModal({ role, catalog, onClose, onDone }) {
  const { permissions: held } = useSession();
  const action = useAction();
  const groups = Object.entries(Object.groupBy(catalog, (p) => p.group));
  const submit = async (event) => {
    const permissions = new FormData(event.currentTarget).getAll('permissions');
    const { name, description } = formValues(event);
    const body = { name, description, permissions };
    const request = () => (role?.id ? api.put(`/roles/${role.id}`, body) : api.post('/roles', body));
    if ((await action.run(request)).ok) onDone();
  };
  return (
    <Modal title={role?.id ? 'Edit role' : 'Add role'} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError error={action.error} />
        <Field label="Name" name="name" defaultValue={role?.name} error={action.fields.name} />
        <Field label="Description" name="description" defaultValue={role?.description} error={action.fields.description} />
        {groups.map(([group, permissions]) => (
          <fieldset key={group}>
            <legend className="mb-1 text-sm font-semibold">{group}</legend>
            {permissions.map((p) => (
              <label key={p.key} className="flex min-h-9 items-center gap-2.5 text-sm has-disabled:text-muted">
                <input
                  type="checkbox"
                  name="permissions"
                  value={p.key}
                  defaultChecked={role?.permissions.includes(p.key)}
                  disabled={!held.includes(p.key)}
                 
                />
                {p.label}
              </label>
            ))}
          </fieldset>
        ))}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={action.busy}>
            {role?.id ? 'Save changes' : 'Add role'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Roles() {
  const can = useCan();
  const { permissions: held } = useSession();
  const roles = useResource('/roles');
  const removal = useAction();
  const [dialog, setDialog] = useState(null);
  const manage = can('roles.manage');
  const close = () => {
    setDialog(null);
    removal.clear();
  };
  const done = () => {
    close();
    roles.reload();
  };
  const remove = async () => {
    if ((await removal.run(() => api.delete(`/roles/${dialog.role.id}`))).ok) done();
  };
  const copy = (role) =>
    setDialog({
      type: 'form',
      role: { ...role, id: null, name: `${role.name} copy`, permissions: role.permissions.filter((p) => held.includes(p)) },
    });
  return (
    <>
      <PageHeader title="Roles" description="A role decides what a member can see and do. Built-in roles are fixed, so copy one to adjust it.">
        {manage && (
          <Button onClick={() => setDialog({ type: 'form' })}>
            <Plus aria-hidden className="size-4" />
            Add role
          </Button>
        )}
      </PageHeader>
      <Panel>
        <Resource of={roles}>
          {({ items, catalog }) => {
            const labelOf = Object.fromEntries(catalog.map((p) => [p.key, p.label]));
            return (
              <ul className="divide-y divide-line">
                {items.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 p-4">
                    <div className="min-w-0 flex-1 basis-72">
                      <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        {r.name}
                        <Badge>{r.isSystem ? 'Built-in' : 'Custom'}</Badge>
                        <span className="font-normal text-muted">
                          {r.memberCount} {r.memberCount === 1 ? 'member' : 'members'}
                        </span>
                      </h2>
                      {r.description && <p className="mt-1 text-sm">{r.description}</p>}
                      <p className="mt-1 text-sm text-muted">
                        {r.permissions.length === catalog.length
                          ? 'All permissions'
                          : r.permissions.map((p) => labelOf[p]).join(', ') || 'No permissions'}
                      </p>
                    </div>
                    {manage && (
                      <div className="flex">
                        <Button variant="ghost" aria-label={`Copy ${r.name}`} onClick={() => copy(r)}>
                          Copy
                        </Button>
                        {!r.isSystem && r.permissions.every((p) => held.includes(p)) && (
                          <>
                            <Button variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => setDialog({ type: 'form', role: r })}>
                              Edit
                            </Button>
                            <Button variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => setDialog({ type: 'delete', role: r })}>
                              Delete
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            );
          }}
        </Resource>
      </Panel>
      {dialog?.type === 'form' && <RoleModal role={dialog.role} catalog={roles.data.catalog} onClose={close} onDone={done} />}
      {dialog?.type === 'delete' && (
        <ConfirmModal title={`Delete ${dialog.role.name}?`} confirmLabel="Delete role" action={removal} onClose={close} onConfirm={remove}>
          This cannot be undone. Roles that still have members cannot be deleted.
        </ConfirmModal>
      )}
    </>
  );
}
