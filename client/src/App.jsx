import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router';
import AppShell from './components/AppShell.jsx';
import { Button, Empty, Loading } from './components/ui.jsx';
import { restoreSession } from './lib/api.js';
import { useCan, useSession } from './lib/store.js';
import Account from './pages/Account.jsx';
import AuditLog from './pages/AuditLog.jsx';
import { AcceptInvite, ForgotPassword, Register, ResetPassword, VerifyEmail } from './pages/auth.jsx';
import { Login } from './pages/Login.jsx';
import Activities from './pages/crm/Activities.jsx';
import CustomerDetail from './pages/crm/CustomerDetail.jsx';
import Customers from './pages/crm/Customers.jsx';
import DealDetail from './pages/crm/DealDetail.jsx';
import Deals from './pages/crm/Deals.jsx';
import LeadDetail from './pages/crm/LeadDetail.jsx';
import Leads from './pages/crm/Leads.jsx';
import { NewQuotation, QuotationDetail } from './pages/crm/QuotationDetail.jsx';
import Quotations from './pages/crm/Quotations.jsx';
import TicketDetail from './pages/crm/TicketDetail.jsx';
import Tickets from './pages/crm/Tickets.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Departments from './pages/Departments.jsx';
import Expenses from './pages/erp/Expenses.jsx';
import { InvoiceDetail, NewInvoice } from './pages/erp/InvoiceDetail.jsx';
import Invoices from './pages/erp/Invoices.jsx';
import Payments from './pages/erp/Payments.jsx';
import ProjectDetail from './pages/erp/ProjectDetail.jsx';
import Projects from './pages/erp/Projects.jsx';
import Tasks from './pages/erp/Tasks.jsx';
import Attendance from './pages/hr/Attendance.jsx';
import CandidateDetail from './pages/hr/CandidateDetail.jsx';
import EmployeeDetail from './pages/hr/EmployeeDetail.jsx';
import Employees from './pages/hr/Employees.jsx';
import JobDetail from './pages/hr/JobDetail.jsx';
import Leave from './pages/hr/Leave.jsx';
import Payroll from './pages/hr/Payroll.jsx';
import PayrollDetail from './pages/hr/PayrollDetail.jsx';
import Payslips from './pages/hr/Payslips.jsx';
import Profile from './pages/hr/Profile.jsx';
import Recruitment from './pages/hr/Recruitment.jsx';
import Landing from './pages/Landing.jsx';
import Members from './pages/Members.jsx';
import Platform from './pages/Platform.jsx';
import Roles from './pages/Roles.jsx';
import Settings from './pages/Settings.jsx';
import Workspaces from './pages/Workspaces.jsx';

// Loaded on demand, because the chart library is large.
const Reports = lazy(() => import('./pages/crm/Reports.jsx'));
const FinancialReport = lazy(() => import('./pages/erp/FinancialReport.jsx'));

function SignedIn() {
  const { status } = useSession();
  const location = useLocation();
  if (status !== 'signedIn') return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <AppShell />;
}

function SignedOut() {
  const { status } = useSession();
  const { state } = useLocation();
  return status === 'signedIn' ? <Navigate to={state?.from ?? '/app'} replace /> : <Outlet />;
}

function InWorkspace() {
  const { organization, role } = useSession();
  if (organization?.status !== 'active' || !role) return <Navigate to="/workspaces" replace />;
  // Remount on workspace change so no page keeps another company's data.
  return <Outlet key={organization.id} />;
}

function Allowed({ permission, children }) {
  const can = useCan();
  return [permission].flat().some(can) ? children : <Empty title="You do not have access to this page">Ask an administrator if you need it.</Empty>;
}

/** Starts a detail page afresh for each record. */
const byId = (Page) =>
  function ById() {
    const { id } = useParams();
    return <Page key={id} id={id} />;
  };

// Pages with several permissions open with any one of them.
const guarded = [
  ['crm/leads', 'crm.read', Leads],
  ['crm/leads/:id', 'crm.read', byId(LeadDetail)],
  ['crm/customers', 'crm.read', Customers],
  ['crm/customers/:id', 'crm.read', byId(CustomerDetail)],
  ['crm/deals', 'crm.read', Deals],
  ['crm/deals/:id', 'crm.read', byId(DealDetail)],
  ['crm/activities', 'crm.read', Activities],
  ['crm/quotations', 'crm.read', Quotations],
  ['crm/quotations/new', 'crm.write', NewQuotation],
  ['crm/quotations/:id', 'crm.read', byId(QuotationDetail)],
  ['crm/tickets', 'crm.read', Tickets],
  ['crm/tickets/:id', 'crm.read', byId(TicketDetail)],
  ['crm/reports', 'crm.read', Reports],
  ['erp/projects', ['erp.projects', 'erp.billing'], Projects],
  ['erp/projects/:id', ['erp.projects', 'erp.billing'], byId(ProjectDetail)],
  ['erp/tasks', ['erp.tasks', 'erp.projects'], Tasks],
  ['erp/invoices', ['erp.billing', 'erp.projects'], Invoices],
  ['erp/invoices/new', 'erp.billing', NewInvoice],
  ['erp/invoices/:id', ['erp.billing', 'erp.projects'], byId(InvoiceDetail)],
  ['erp/payments', 'erp.billing', Payments],
  ['erp/expenses', ['erp.expenses', 'erp.expenses.approve'], Expenses],
  ['erp/reports', 'erp.reports', FinancialReport],
  ['hr/me', 'hr.self', Profile],
  ['hr/attendance', ['hr.self', 'hr.manage'], Attendance],
  ['hr/leave', ['hr.self', 'hr.manage'], Leave],
  ['hr/payslips', 'hr.self', Payslips],
  ['hr/payroll', ['hr.salary', 'hr.payroll.approve'], Payroll],
  ['hr/payroll/:id', ['hr.salary', 'hr.payroll.approve'], byId(PayrollDetail)],
  ['hr/recruitment', 'hr.recruit', Recruitment],
  ['hr/jobs/:id', 'hr.recruit', byId(JobDetail)],
  ['hr/candidates/:id', 'hr.recruit', byId(CandidateDetail)],
  ['hr/employees', 'hr.manage', Employees],
  ['hr/employees/:id', 'hr.manage', byId(EmployeeDetail)],
  ['members', 'members.read', Members],
  ['departments', 'departments.read', Departments],
  ['roles', 'roles.read', Roles],
  ['audit', 'audit.read', AuditLog],
  ['settings', 'organization.update', Settings],
];

export default function App() {
  const { status, user } = useSession();
  useEffect(() => {
    restoreSession();
  }, []);

  if (status === 'loading') return <Loading label="Opening Syncora" />;
  if (status === 'unavailable') {
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="text-center">
          <Empty title="Syncora is not reachable">Check your connection, then try again.</Empty>
          <Button onClick={() => window.location.reload()}>Try again</Button>
        </div>
      </div>
    );
  }
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/accept-invite" element={<AcceptInvite />} />
      <Route element={<SignedOut />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
      </Route>
      <Route element={<SignedIn />}>
        <Route path="/workspaces" element={<Workspaces />} />
        <Route path="/account" element={<Account />} />
        {user?.isSuperAdmin && <Route path="/platform" element={<Platform />} />}
        <Route path="/app" element={<InWorkspace />}>
          <Route index element={<Dashboard />} />
          {guarded.map(([path, permission, Page]) => (
            <Route
              key={path}
              path={path}
              element={
                <Allowed permission={permission}>
                  <Suspense fallback={<Loading />}>
                    <Page />
                  </Suspense>
                </Allowed>
              }
            />
          ))}
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
