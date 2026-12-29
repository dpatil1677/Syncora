import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router';
import { brand } from './brand.js';
import AppShell from './components/AppShell.jsx';
import { Button, Empty, Loading } from './components/ui.jsx';
import { restoreSession } from './lib/api.js';
import { useCan, useSession } from './lib/store.js';
import Account from './pages/Account.jsx';
import AuditLog from './pages/AuditLog.jsx';
import { AcceptInvite, ForgotPassword, Register, ResetPassword, VerifyEmail } from './pages/auth.jsx';
import { Login } from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Departments from './pages/Departments.jsx';
import Members from './pages/Members.jsx';
import Platform from './pages/Platform.jsx';
import Roles from './pages/Roles.jsx';
import Settings from './pages/Settings.jsx';
import Workspaces from './pages/Workspaces.jsx';

// Loaded when first opened, so signing in does not download every module.
const Site = lazy(() => import('./site/Site.jsx'));
const Reports = lazy(() => import('./pages/crm/Reports.jsx'));
const Activities = lazy(() => import('./pages/crm/Activities.jsx'));
const CustomerDetail = lazy(() => import('./pages/crm/CustomerDetail.jsx'));
const Customers = lazy(() => import('./pages/crm/Customers.jsx'));
const DealDetail = lazy(() => import('./pages/crm/DealDetail.jsx'));
const Deals = lazy(() => import('./pages/crm/Deals.jsx'));
const LeadDetail = lazy(() => import('./pages/crm/LeadDetail.jsx'));
const Leads = lazy(() => import('./pages/crm/Leads.jsx'));
const Quotations = lazy(() => import('./pages/crm/Quotations.jsx'));
const TicketDetail = lazy(() => import('./pages/crm/TicketDetail.jsx'));
const Tickets = lazy(() => import('./pages/crm/Tickets.jsx'));
const Expenses = lazy(() => import('./pages/erp/Expenses.jsx'));
const Invoices = lazy(() => import('./pages/erp/Invoices.jsx'));
const Payments = lazy(() => import('./pages/erp/Payments.jsx'));
const ProjectDetail = lazy(() => import('./pages/erp/ProjectDetail.jsx'));
const Projects = lazy(() => import('./pages/erp/Projects.jsx'));
const Tasks = lazy(() => import('./pages/erp/Tasks.jsx'));
const Attendance = lazy(() => import('./pages/hr/Attendance.jsx'));
const CandidateDetail = lazy(() => import('./pages/hr/CandidateDetail.jsx'));
const EmployeeDetail = lazy(() => import('./pages/hr/EmployeeDetail.jsx'));
const Employees = lazy(() => import('./pages/hr/Employees.jsx'));
const JobDetail = lazy(() => import('./pages/hr/JobDetail.jsx'));
const Leave = lazy(() => import('./pages/hr/Leave.jsx'));
const Payroll = lazy(() => import('./pages/hr/Payroll.jsx'));
const PayrollDetail = lazy(() => import('./pages/hr/PayrollDetail.jsx'));
const Payslips = lazy(() => import('./pages/hr/Payslips.jsx'));
const Profile = lazy(() => import('./pages/hr/Profile.jsx'));
const Recruitment = lazy(() => import('./pages/hr/Recruitment.jsx'));
const NewQuotation = lazy(() => import('./pages/crm/QuotationDetail.jsx').then((m) => ({ default: m.NewQuotation })));
const QuotationDetail = lazy(() => import('./pages/crm/QuotationDetail.jsx').then((m) => ({ default: m.QuotationDetail })));
const InvoiceDetail = lazy(() => import('./pages/erp/InvoiceDetail.jsx').then((m) => ({ default: m.InvoiceDetail })));
const NewInvoice = lazy(() => import('./pages/erp/InvoiceDetail.jsx').then((m) => ({ default: m.NewInvoice })));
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
  const { user, organization, role } = useSession();
  if (organization?.status !== 'active' || !role) return <Navigate to="/workspaces" replace />;
  if (organization.settings.requireTwoStep && !user.twoStep) return <Navigate to="/account" replace />;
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

// Every other address belongs to the public site, which opens without waiting for the session.
const APP_PAGES = /^\/(app|login|register|forgot-password|reset-password|verify-email|accept-invite|workspaces|account|platform)(\/|$)/;

export default function App() {
  const { status, user } = useSession();
  const { pathname } = useLocation();
  const inApp = APP_PAGES.test(pathname);
  useEffect(() => {
    restoreSession();
  }, []);

  if (inApp && status === 'loading') return <Loading label={`Opening ${brand.name}`} />;
  if (inApp && status === 'unavailable') {
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="text-center">
          <Empty title={`${brand.name} is not reachable`}>Check your connection, then try again.</Empty>
          <Button onClick={() => window.location.reload()}>Try again</Button>
        </div>
      </div>
    );
  }
  return (
    <Routes>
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
          <Route path="*" element={<Empty title="Page not found">Check the address, or choose a page from the menu.</Empty>} />
        </Route>
      </Route>
      <Route
        path="*"
        element={
          <Suspense fallback={<Loading />}>
            <Site />
          </Suspense>
        }
      />
    </Routes>
  );
}
