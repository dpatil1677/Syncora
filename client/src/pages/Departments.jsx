import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button, Cell, ConfirmModal, Empty, Field, FormError, Modal, PageHeader, Panel, Resource, Table } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formValues, useAction, useResource } from '../lib/hooks.js';
import { useCan } from '../lib/store.js';

function DepartmentModal({ department, onClose, onDone }) {
  const can = useCan();
  const action = useAction();
  const canPick = can('members.read');
  const members = useResource(canPick ? '/members' : null);
  const submit = async (event) => {
    const values = formValues(event);
    // Without the member list the manager cannot be chosen, so keep the current one.
    const managerId = members.data ? values.managerId || null : (department?.manager?.id ?? null);
    const body = { name: values.name, managerId };
    const request = () => (department ? api.put(`/departments/${department.id}`, body) : api.post('/departments', body));
    if ((await action.run(request)).ok) onDone();
  };
  return (
    <Modal title={department ? 'Edit department' : 'Add department'} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError error={action.error} />
        <Field label="Name" name="name" defaultValue={department?.name} error={action.fields.name} />
        {members.data && (
          <Field as="select" label="Manager" name="managerId" defaultValue={department?.manager?.id ?? ''}>
            <option value="">No manager</option>
            {members.data.items
              .filter((m) => m.status === 'active' || m.id === department?.manager?.id)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </Field>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={action.busy} disabled={members.loading}>
            {department ? 'Save changes' : 'Add department'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Departments() {
  const can = useCan();
  const departments = useResource('/departments');
  const removal = useAction();
  const [dialog, setDialog] = useState(null);
  const manage = can('departments.manage');
  const close = () => {
    setDialog(null);
    removal.clear();
  };
  const done = () => {
    close();
    departments.reload();
  };
  const remove = async () => {
    if ((await removal.run(() => api.delete(`/departments/${dialog.department.id}`))).ok) done();
  };
  return (
    <>
      <PageHeader title="Departments" description="Teams in this workspace and who leads them.">
        {manage && (
          <Button onClick={() => setDialog({ type: 'form' })}>
            <Plus aria-hidden className="size-4" />
            Add department
          </Button>
        )}
      </PageHeader>
      <Panel>
        <Resource of={departments}>
          {({ items }) =>
            items.length === 0 ? (
              <Empty title="No departments yet">{manage ? 'Add your first one to start grouping people.' : 'An administrator has not added any.'}</Empty>
            ) : (
              <Table columns={['Name', 'Manager', 'Active members', 'Actions']}>
                {items.map((d) => (
                  <tr key={d.id}>
                    <Cell className="font-medium">{d.name}</Cell>
                    <Cell>{d.manager?.name ?? 'None'}</Cell>
                    <Cell className="tabular-nums">{d.memberCount}</Cell>
                    <Cell className="text-right whitespace-nowrap">
                      {manage && (
                        <>
                          <Button variant="ghost" aria-label={`Edit ${d.name}`} onClick={() => setDialog({ type: 'form', department: d })}>
                            Edit
                          </Button>
                          <Button variant="ghost" aria-label={`Delete ${d.name}`} onClick={() => setDialog({ type: 'delete', department: d })}>
                            Delete
                          </Button>
                        </>
                      )}
                    </Cell>
                  </tr>
                ))}
              </Table>
            )
          }
        </Resource>
      </Panel>
      {dialog?.type === 'form' && <DepartmentModal department={dialog.department} onClose={close} onDone={done} />}
      {dialog?.type === 'delete' && (
        <ConfirmModal title={`Delete ${dialog.department.name}?`} confirmLabel="Delete department" action={removal} onClose={close} onConfirm={remove}>
          Its members stay in the workspace without a department.
        </ConfirmModal>
      )}
    </>
  );
}
