import { useState } from 'react';
import { useNavigate } from 'react-router';
import { BackLink } from '../../components/records.jsx';
import { Alert, Button, ConfirmModal, Details, Field, FormModal, PageHeader, Panel, Resource, Section } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useAction, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { EmployeeModal } from './Employees.jsx';
import LeaveBalances from './LeaveBalances.jsx';
import SalarySection from './SalarySection.jsx';
import { EMPLOYMENT_TYPES, formatDay, LeaveRequests, MonthAttendance, useClock } from './shared.jsx';

const ACCOUNTS = {
  active: 'Can sign in',
  inactive: 'Deactivated',
  invited: 'Invited, has not joined yet',
  expired: 'Invitation expired. Resend it from Members.',
  none: 'No account. Invite them from Members with this email address.',
};

export const EmployeeDetails = ({ employee: e }) => (
  <Details
    items={[
      ['Employee ID', e.code],
      ['Email', e.email],
      ['Job title', e.designation],
      ['Department', e.department?.name],
      ['Reports to', e.manager?.name],
      ['Employment', EMPLOYMENT_TYPES[e.employmentType]],
      ['Joined on', formatDay(e.joinedOn)],
      ['Left on', e.leftOn && formatDay(e.leftOn)],
      ['Phone', e.phone],
      ['Date of birth', e.dateOfBirth && formatDay(e.dateOfBirth)],
      ['Emergency contact', [e.emergencyName, e.emergencyPhone].filter(Boolean).join(', ')],
      ['Address', e.address],
      ['Account', ACCOUNTS[e.account]],
    ]}
  />
);

export default function EmployeeDetail({ id }) {
  const can = useCan();
  const navigate = useNavigate();
  const { today } = useClock();
  const record = useResource(`/hr/employees/${id}`);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const [leaveVersion, setLeaveVersion] = useState(0);
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const done = () => {
    close();
    record.reload();
  };
  const setStatus = (body) => api.patch(`/hr/employees/${id}/status`, body);
  return (
    <>
      <BackLink to="/app/hr/employees">Employees</BackLink>
      <Resource of={record}>
        {({ employee }) => {
          const left = employee.status === 'left';
          return (
            <>
              <PageHeader title={employee.name} description={employee.designation}>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" onClick={() => setDialog('delete')}>
                    Delete
                  </Button>
                  <Button variant="secondary" onClick={() => setDialog(left ? 'return' : 'leave')}>
                    {left ? 'Mark as returned' : 'Mark as left'}
                  </Button>
                  <Button onClick={() => setDialog('edit')}>Edit</Button>
                </div>
              </PageHeader>
              {left && employee.account === 'active' && (
                <div className="mb-4">
                  <Alert>This person has left but can still sign in. An administrator can deactivate the account from Members.</Alert>
                </div>
              )}
              <Panel className="p-5">
                <EmployeeDetails employee={employee} />
              </Panel>
              {can('hr.salary') && <SalarySection employee={employee} />}
              <Section title="Attendance">
                <MonthAttendance employeeId={id} />
              </Section>
              <Section title="Leave balance">
                <LeaveBalances employee={employee} version={leaveVersion} />
              </Section>
              <Section title="Leave requests">
                <LeaveRequests params={{ scope: 'review', employeeId: id }} empty="No leave requests" onChange={() => setLeaveVersion((v) => v + 1)} />
              </Section>

              {dialog === 'edit' && <EmployeeModal employee={employee} onClose={close} onDone={done} />}
              {dialog === 'leave' && (
                <FormModal title={`Mark ${employee.name} as left?`} submitLabel="Mark as left" onClose={close} onSubmit={({ leftOn }) => setStatus({ status: 'left', leftOn })} onDone={done}>
                  {(errors) => (
                    <>
                      <p className="text-sm text-muted">Their records stay. Administrators are told to deactivate the account, which this does not do.</p>
                      <Field label="Last working day" name="leftOn" type="date" max={today} defaultValue={today} error={errors.leftOn} />
                    </>
                  )}
                </FormModal>
              )}
              {dialog === 'return' && (
                <ConfirmModal
                  title={`Mark ${employee.name} as returned?`}
                  confirmLabel="Mark as returned"
                  action={action}
                  onClose={close}
                  onConfirm={async () => {
                    if ((await action.run(() => setStatus({ status: 'active' }))).ok) done();
                  }}
                >
                  They count as a current employee again, and their last working day is cleared.
                </ConfirmModal>
              )}
              {dialog === 'delete' && (
                <ConfirmModal
                  title={`Delete ${employee.name}?`}
                  confirmLabel="Delete employee"
                  action={action}
                  onClose={close}
                  onConfirm={async () => {
                    if ((await action.run(() => api.delete(`/hr/employees/${id}`))).ok) navigate('/app/hr/employees', { replace: true });
                  }}
                >
                  Only for records added by mistake. An unanswered invitation is revoked too. This cannot be undone.
                </ConfirmModal>
              )}
            </>
          );
        }}
      </Resource>
    </>
  );
}
