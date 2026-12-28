import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { FilterSelect, Options, RecordLink, SearchBox } from '../../components/records.jsx';
import { ExportButton } from '../../components/ExportButton.jsx';
import { Badge, Button, Cell, Empty, Field, FormModal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { query, useDebounced, useResource } from '../../lib/hooks.js';
import { useCan, useSession } from '../../lib/store.js';
import { EMPLOYMENT_TYPES, useClock } from './shared.jsx';

/** Keeps the current choice in a list that may not include it. */
export const withCurrent = (items, current) => (current && !items.some((i) => i.id === current.id) ? [current, ...items] : items);
export const Choices = ({ items }) =>
  items.map((i) => (
    <option key={i.id} value={i.id}>
      {i.name}
    </option>
  ));

/** The role of someone who has no account yet. */
export function RoleField({ error }) {
  const can = useCan();
  const { permissions } = useSession();
  const roles = useResource(can('roles.read') && can('members.invite') ? '/roles' : null).data?.items ?? [];
  return (
    <Field as="select" label="Role" name="roleId" defaultValue="" error={error && 'Choose a role'}>
      <option value="">Choose a role</option>
      {/* Only roles the API would accept from this user. */}
      <Choices items={roles.filter((r) => r.permissions.every((p) => permissions.includes(p)))} />
    </Field>
  );
}

/** Links an existing member, or asks for the email address and role of someone new. */
function AccountFields({ email, onEmail, errors }) {
  const can = useCan();
  const members = useResource(can('members.read') ? '/members' : null).data?.items ?? [];
  const known = useResource('/hr/employees?limit=100').data?.items ?? [];
  const unlinked = members.filter((m) => m.status === 'active' && !known.some((e) => e.email === m.email));
  return (
    <>
      <Field as="select" label="Account" value={email} onChange={(e) => onEmail(e.target.value, unlinked.find((m) => m.email === e.target.value))} hint={email ? undefined : 'They get an email with a link to join.'}>
        <option value="">Invite someone new</option>
        {unlinked.map((m) => (
          <option key={m.id} value={m.email}>
            {m.name} ({m.email})
          </option>
        ))}
      </Field>
      {!email && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" name="email" type="email" error={errors.email} />
          <RoleField error={errors.roleId} />
        </div>
      )}
    </>
  );
}

export function EmployeeModal({ employee, onClose, onDone }) {
  const can = useCan();
  const { today } = useClock();
  const [account, setAccount] = useState({ email: '', name: '' });
  const departments = withCurrent(useResource(can('departments.read') ? '/departments' : null).data?.items ?? [], employee?.department);
  const everyone = useResource('/hr/employees?limit=100&status=active').data?.items ?? [];
  const managers = withCurrent(everyone.filter((e) => e.id !== employee?.id), employee?.manager);
  const save = (values) => {
    const body = { ...values, departmentId: values.departmentId || null, managerId: values.managerId || null, dateOfBirth: values.dateOfBirth || null };
    if (employee) return api.put(`/hr/employees/${employee.id}`, body, editing(employee));
    return api.post('/hr/employees', { ...body, email: account.email || values.email, roleId: values.roleId || undefined });
  };
  return (
    <FormModal title={employee ? 'Edit employee' : 'Add employee'} submitLabel={employee ? 'Save changes' : 'Add employee'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          {!employee && <AccountFields email={account.email} onEmail={(email, member) => setAccount({ email, name: member?.name ?? '' })} errors={errors} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field key={account.email} label="Full name" name="name" defaultValue={employee?.name ?? account.name} error={errors.name} />
            <Field label="Job title" name="designation" defaultValue={employee?.designation} error={errors.designation} />
            {/* The keys apply the current choice once the lists have arrived. */}
            <Field key={`d${departments.length}`} as="select" label="Department" name="departmentId" defaultValue={employee?.department?.id ?? ''}>
              <option value="">No department</option>
              <Choices items={departments} />
            </Field>
            <Field key={`m${managers.length}`} as="select" label="Reports to" name="managerId" defaultValue={employee?.manager?.id ?? ''} error={errors.managerId} hint="Decides their leave and corrections. Without one, HR does.">
              <option value="">Nobody</option>
              <Choices items={managers} />
            </Field>
            <Field as="select" label="Employment" name="employmentType" defaultValue={employee?.employmentType ?? 'full_time'}>
              <Options of={EMPLOYMENT_TYPES} />
            </Field>
            <Field label="Joined on" name="joinedOn" type="date" defaultValue={employee?.joinedOn ?? today} error={errors.joinedOn} />
            <Field label="Phone" name="phone" type="tel" defaultValue={employee?.phone} error={errors.phone} />
            <Field label="Date of birth" name="dateOfBirth" type="date" max={today} defaultValue={employee?.dateOfBirth ?? ''} error={errors.dateOfBirth} />
            <Field label="Emergency contact" name="emergencyName" defaultValue={employee?.emergencyName} error={errors.emergencyName} />
            <Field label="Emergency phone" name="emergencyPhone" type="tel" defaultValue={employee?.emergencyPhone} error={errors.emergencyPhone} />
          </div>
          <Field as="textarea" rows={2} label="Address" name="address" defaultValue={employee?.address} error={errors.address} />
        </>
      )}
    </FormModal>
  );
}

export default function Employees() {
  const can = useCan();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ status: 'active', departmentId: '', page: 1 });
  const [adding, setAdding] = useState(false);
  const q = useDebounced(text);
  const employees = useResource(`/hr/employees?${query({ q, ...filter })}`);
  const departments = useResource(can('departments.read') ? '/departments' : null).data?.items ?? [];
  const set = (change) => setFilter((f) => ({ ...f, page: 1, ...change }));
  return (
    <>
      <PageHeader title="Employees" description="Employment records. Only HR and the employee can see personal details.">
        <Button onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          Add employee
        </Button>
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search employees"
          value={text}
          onChange={(value) => {
            setText(value);
            set({});
          }}
        />
        <FilterSelect label="Status" value={filter.status} onChange={(status) => set({ status })}>
          <option value="active">Current employees</option>
          <option value="left">Left</option>
          <option value="">Everyone</option>
        </FilterSelect>
        <FilterSelect label="Department" value={filter.departmentId} onChange={(departmentId) => set({ departmentId })}>
          <option value="">Any department</option>
          <Choices items={departments} />
        </FilterSelect>
        <ExportButton path="/hr/employees" filters={{ q, ...filter }} name="employees" />
      </div>
      <Panel>
        <Resource of={employees}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No employees here" />
            ) : (
              <>
                <Table columns={['Name', 'Job title', 'Department', 'Reports to', 'Status']}>
                  {data.items.map((e) => (
                    <tr key={e.id}>
                      <Cell className="min-w-40">
                        <RecordLink to={`/app/hr/employees/${e.id}`}>{e.name}</RecordLink>
                        <span className="block text-muted">{e.code}</span>
                      </Cell>
                      <Cell>{e.designation}</Cell>
                      <Cell>{e.department?.name ?? 'None'}</Cell>
                      <Cell>{e.manager?.name ?? 'Nobody'}</Cell>
                      <Cell>
                        {e.status === 'left' ? <Badge>Left</Badge> : e.hasAccount ? <Badge tone="good">Active</Badge> : <Badge>No account yet</Badge>}
                      </Cell>
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={(page) => setFilter((f) => ({ ...f, page }))} />
              </>
            )
          }
        </Resource>
      </Panel>
      {adding && <EmployeeModal onClose={() => setAdding(false)} onDone={({ employee }) => navigate(`/app/hr/employees/${employee.id}`)} />}
    </>
  );
}
