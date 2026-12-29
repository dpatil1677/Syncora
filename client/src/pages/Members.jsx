import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { LocalMail } from '../components/LocalMail.jsx';
import { Alert, Badge, Button, Cell, ConfirmModal, Empty, Field, FormError, Modal, PageHeader, Panel, Resource, Table } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formatDate, formValues, useAction, useResource } from '../lib/hooks.js';
import { useCan, useSession } from '../lib/store.js';
import { Handover } from './Handover.jsx';

function RoleAndDepartment({ roles, departments, member, fields, lockRole }) {
  return (
    <>
      <Field as="select" label="Role" name="roleId" defaultValue={member?.role?.id ?? ''} disabled={lockRole} error={fields.roleId && 'Choose a role'} hint={lockRole ? 'Another administrator must change your own role.' : undefined}>
        <option value="" disabled>
          Choose a role
        </option>
        {roles.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </Field>
      <Field as="select" label="Department" name="departmentId" defaultValue={member?.department?.id ?? ''}>
        <option value="">No department</option>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </Field>
    </>
  );
}

const ModalActions = ({ busy, label, onClose }) => (
  <div className="flex justify-end gap-2 pt-2">
    <Button variant="secondary" onClick={onClose}>
      Cancel
    </Button>
    <Button type="submit" busy={busy}>
      {label}
    </Button>
  </div>
);

function InviteModal({ roles, departments, onClose, onDone }) {
  const action = useAction();
  const submit = async (event) => {
    const values = formValues(event);
    const body = { email: values.email, roleId: values.roleId ?? '', departmentId: values.departmentId || null };
    if ((await action.run(() => api.post('/invitations', body))).ok) onDone(`Invitation sent to ${values.email}.`, values.email);
  };
  return (
    <Modal title="Invite a member" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError error={action.error} />
        <Field label="Email" name="email" type="email" error={action.fields.email} />
        <RoleAndDepartment roles={roles} departments={departments} fields={action.fields} />
        <ModalActions busy={action.busy} label="Send invitation" onClose={onClose} />
      </form>
    </Modal>
  );
}

function EditModal({ member, isSelf, roles, departments, onClose, onDone }) {
  const action = useAction();
  const submit = async (event) => {
    const values = formValues(event);
    const body = { departmentId: values.departmentId || null };
    if (values.roleId && values.roleId !== member.role?.id) body.roleId = values.roleId;
    if ((await action.run(() => api.patch(`/members/${member.id}`, body))).ok) onDone(`${member.name} was updated.`);
  };
  return (
    <Modal title={`Edit ${member.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError error={action.error} />
        <RoleAndDepartment roles={roles} departments={departments} member={member} fields={action.fields} lockRole={isSelf} />
        <ModalActions busy={action.busy} label="Save changes" onClose={onClose} />
      </form>
    </Modal>
  );
}

function Invitations({ resource, onChange }) {
  const action = useAction();
  const { organization } = useSession();
  const act = async (fn, message, email) => {
    if ((await action.run(fn)).ok) onChange(message, email);
  };
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-lg font-semibold">Pending invitations</h2>
      <FormError error={action.error} />
      <Panel>
        <Resource of={resource}>
          {({ items }) =>
            items.length === 0 ? (
              <Empty title="No pending invitations" />
            ) : (
              <Table columns={['Email', 'Role', 'Department', 'Expires', 'Actions']}>
                {items.map((i) => (
                  <tr key={i.id}>
                    <Cell className="font-medium">{i.email}</Cell>
                    <Cell>{i.role?.name}</Cell>
                    <Cell>{i.department?.name ?? 'None'}</Cell>
                    <Cell>{i.expired ? <Badge tone="bad">Expired</Badge> : formatDate(i.expiresAt, organization.settings.timezone)}</Cell>
                    <Cell className="text-right whitespace-nowrap">
                      <Button variant="ghost" disabled={action.busy} aria-label={`Resend invitation to ${i.email}`} onClick={() => act(() => api.post(`/invitations/${i.id}/resend`), `A new link was sent to ${i.email}.`, i.email)}>
                        Resend
                      </Button>
                      <Button variant="ghost" disabled={action.busy} aria-label={`Revoke invitation to ${i.email}`} onClick={() => act(() => api.delete(`/invitations/${i.id}`), `The invitation to ${i.email} was revoked.`)}>
                        Revoke
                      </Button>
                    </Cell>
                  </tr>
                ))}
              </Table>
            )
          }
        </Resource>
      </Panel>
    </section>
  );
}

export default function Members() {
  const can = useCan();
  const { user, permissions } = useSession();
  const members = useResource('/members');
  const invitations = useResource(can('members.invite') ? '/invitations' : null);
  const roles = useResource(can('roles.read') ? '/roles' : null);
  const departments = useResource(can('departments.read') ? '/departments' : null);
  const [dialog, setDialog] = useState(null);
  const [message, setMessage] = useState(null);
  const [invited, setInvited] = useState(null);
  const status = useAction();

  // Only offer roles the API would accept from this user.
  const assignable = roles.data?.items.filter((r) => r.permissions.every((p) => permissions.includes(p))) ?? [];
  const options = { roles: assignable, departments: departments.data?.items ?? [] };
  const canPick = Boolean(roles.data);

  const close = () => {
    setDialog(null);
    status.clear();
  };
  const done = (text, email = null) => {
    close();
    setMessage(text);
    setInvited(email);
    members.reload();
    invitations.reload();
  };
  const setStatus = async (member, next) => {
    const { ok } = await status.run(() => api.patch(`/members/${member.id}`, { status: next }));
    if (ok) done(`${member.name} is now ${next}.`);
  };

  return (
    <>
      <PageHeader title="Members" description="People who can open this workspace.">
        {can('members.invite') && canPick && (
          <Button onClick={() => setDialog({ type: 'invite' })}>
            <UserPlus aria-hidden className="size-4" />
            Invite member
          </Button>
        )}
      </PageHeader>
      <div className="mb-4 empty:hidden">
        {invited && <LocalMail key={message} to={invited} />}
        <Alert tone="info">{message}</Alert>
        {!dialog && <FormError error={status.error} />}
      </div>
      <Panel>
        <Resource of={members}>
          {({ items }) => (
            <Table columns={['Name', 'Role', 'Department', 'Status', 'Actions']}>
              {items.map((m) => (
                <tr key={m.id}>
                  <Cell>
                    <span className="block font-medium">{m.name}</span>
                    <span className="block text-muted">{m.email}</span>
                  </Cell>
                  <Cell>{m.role?.name ?? 'None'}</Cell>
                  <Cell>{m.department?.name ?? 'None'}</Cell>
                  <Cell>
                    <Badge tone={m.status === 'active' ? 'good' : 'neutral'}>{m.status === 'active' ? 'Active' : 'Inactive'}</Badge>
                  </Cell>
                  <Cell className="text-right whitespace-nowrap">
                    {can('members.manage') && (
                      <Button variant="ghost" aria-label={`Hand over the work of ${m.name}`} onClick={() => setDialog({ type: 'handover', member: m })}>
                        Hand over
                      </Button>
                    )}
                    {can('members.manage') && canPick && (
                      <Button variant="ghost" aria-label={`Edit ${m.name}`} onClick={() => setDialog({ type: 'edit', member: m })}>
                        Edit
                      </Button>
                    )}
                    {can('members.manage') && m.email !== user.email && (
                      <Button
                        variant="ghost"
                        aria-label={`${m.status === 'active' ? 'Deactivate' : 'Reactivate'} ${m.name}`}
                        disabled={status.busy}
                        onClick={() => (m.status === 'active' ? setDialog({ type: 'deactivate', member: m }) : setStatus(m, 'active'))}
                      >
                        {m.status === 'active' ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    )}
                  </Cell>
                </tr>
              ))}
            </Table>
          )}
        </Resource>
      </Panel>
      {can('members.invite') && <Invitations resource={invitations} onChange={done} />}

      {dialog?.type === 'invite' && <InviteModal {...options} onClose={close} onDone={done} />}
      {dialog?.type === 'edit' && <EditModal {...options} member={dialog.member} isSelf={dialog.member.email === user.email} onClose={close} onDone={done} />}
      {dialog?.type === 'handover' && <Handover member={dialog.member} members={members.data.items} onClose={close} onDone={done} />}
      {dialog?.type === 'deactivate' && (
        <ConfirmModal title={`Deactivate ${dialog.member.name}?`} confirmLabel="Deactivate" action={status} onClose={close} onConfirm={() => setStatus(dialog.member, 'inactive')}>
          They lose access to this workspace immediately. Their records stay in their name until you use Hand over. You can reactivate them later.
        </ConfirmModal>
      )}
    </>
  );
}
