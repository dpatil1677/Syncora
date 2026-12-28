import { RecordLink } from '../../components/records.jsx';
import { PageHeader, Panel, Resource } from '../../components/ui.jsx';
import { useResource } from '../../lib/hooks.js';
import { EmployeeDetails } from './EmployeeDetail.jsx';
import MyInterviews from './Interviews.jsx';
import { NoRecord, Today } from './shared.jsx';

/** The employee's own record. */
export default function Profile() {
  const me = useResource('/hr/me');
  return (
    <>
      <PageHeader title="My profile" description="Your employment record. Ask HR if something is wrong." />
      <Resource of={me}>
        {(data) =>
          data.employee ? (
            <>
              {data.employee.status === 'active' && <Today me={data} onChange={me.reload} />}
              <Panel className="p-5">
                <EmployeeDetails employee={data.employee} />
              </Panel>
              <MyInterviews />
              <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <RecordLink to="/app/hr/attendance">Your attendance</RecordLink>
                <RecordLink to="/app/hr/leave">Your leave</RecordLink>
                <RecordLink to="/app/hr/payslips">Your salary slips</RecordLink>
                <RecordLink to="/app/erp/tasks">Your tasks</RecordLink>
              </p>
            </>
          ) : (
            <>
              <NoRecord />
              <MyInterviews />
            </>
          )
        }
      </Resource>
    </>
  );
}
