import clsx from 'clsx';
import {
  ArrowRight, Banknote, Briefcase, CalendarCheck, CalendarDays, ChartNoAxesCombined, CircleAlert, CircleCheckBig, CircleX, ClipboardCheck, Clock, Columns3, FolderKanban, HandCoins, LifeBuoy, ListTodo, Mail, Network, Percent, ReceiptText, UserPlus, UserSearch, Users,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router';
import { PageHeader, Panel, Resource } from '../components/ui.jsx';
import { useResource } from '../lib/hooks.js';
import { formatMoney } from '../lib/money.js';
import { useCan, useSession } from '../lib/store.js';
import Today from './Today.jsx';

const labels = {
  activeMembers: 'Active members',
  pendingInvitations: 'Pending invitations',
  departments: 'Departments',
  activeLeads: 'Active leads',
  openDeals: 'Open deals',
  dealsWon: 'Won',
  dealsLost: 'Lost',
  winRate: 'Win rate',
  dueFollowUps: 'Follow-ups due',
  openTickets: 'Open tickets',
  activeProjects: 'Open projects',
  openTasks: 'Open tasks',
  overdueTasks: 'Overdue tasks',
  myOpenTasks: 'Your open tasks',
  myOverdueTasks: 'Your overdue tasks',
  outstanding: 'Outstanding',
  receivedThisMonth: 'Received this month',
  overdueInvoices: 'Overdue invoices',
  draftInvoices: 'Draft invoices',
  expensesToApprove: 'Expenses to approve',
  expensesThisMonth: 'Spent this month',
  marginThisMonth: 'Margin this month',
  headcount: 'Employees',
  presentToday: 'Present today',
  onLeaveToday: 'On leave today',
  vacancies: 'Vacancies',
  candidates: 'Candidates in progress',
  payrollToApprove: 'Payroll to approve',
  leaveToDecide: 'Leave to decide',
  correctionsToDecide: 'Corrections to decide',
};
const links = {
  activeLeads: '/app/crm/leads',
  openDeals: '/app/crm/deals',
  dueFollowUps: '/app/crm/activities',
  openTickets: '/app/crm/tickets',
  activeProjects: '/app/erp/projects',
  openTasks: '/app/erp/tasks',
  myOpenTasks: '/app/erp/tasks',
  outstanding: '/app/erp/invoices',
  receivedThisMonth: '/app/erp/payments',
  expensesToApprove: '/app/erp/expenses',
  marginThisMonth: '/app/erp/reports',
  headcount: '/app/hr/employees',
  presentToday: '/app/hr/attendance',
  onLeaveToday: '/app/hr/leave',
  vacancies: '/app/hr/recruitment',
  candidates: '/app/hr/recruitment?view=candidates',
  payrollToApprove: '/app/hr/payroll',
  leaveToDecide: '/app/hr/leave',
  correctionsToDecide: '/app/hr/attendance',
};

function show(key, value) {
  if (key === 'winRate') return value === null ? 'No closed deals' : `${value}%`;
  if (Array.isArray(value)) return value.length ? value.map((v) => formatMoney(v.amount, v.currency)).join(' + ') : 'None';
  return value;
}
const icons = {
  activeMembers: Users,
  pendingInvitations: Mail,
  departments: Network,
  activeLeads: UserSearch,
  openDeals: Columns3,
  dealsWon: CircleCheckBig,
  dealsLost: CircleX,
  winRate: Percent,
  dueFollowUps: CalendarCheck,
  openTickets: LifeBuoy,
  activeProjects: FolderKanban,
  openTasks: ListTodo,
  overdueTasks: CircleAlert,
  myOpenTasks: ListTodo,
  myOverdueTasks: CircleAlert,
  outstanding: HandCoins,
  receivedThisMonth: Banknote,
  overdueInvoices: CircleAlert,
  draftInvoices: ReceiptText,
  expensesToApprove: ClipboardCheck,
  expensesThisMonth: Wallet,
  marginThisMonth: ChartNoAxesCombined,
  headcount: Users,
  presentToday: Clock,
  onLeaveToday: CalendarDays,
  vacancies: Briefcase,
  candidates: UserPlus,
  payrollToApprove: ClipboardCheck,
  leaveToDecide: ClipboardCheck,
  correctionsToDecide: ClipboardCheck,
};
/** Someone is waiting for a decision, or a date has passed. The label says which. */
const waiting = new Set(['dueFollowUps', 'overdueTasks', 'myOverdueTasks', 'overdueInvoices', 'expensesToApprove', 'payrollToApprove', 'leaveToDecide', 'correctionsToDecide']);

function Figure({ name, value }) {
  const Icon = icons[name];
  const urgent = waiting.has(name) && value > 0;
  const to = links[name];
  const long = value === null || Array.isArray(value);
  return (
    <div
      className={clsx(
        'group relative flex flex-col rounded-2xl border bg-white p-4 shadow-card transition duration-200 sm:p-5',
        urgent ? 'border-[#e3b873]' : 'border-line',
        to && 'hover:-translate-y-0.5 hover:border-accent hover:shadow-raised',
      )}
    >
      <span aria-hidden className={clsx('mb-3 grid size-10 place-items-center rounded-xl', urgent ? 'bg-warn-soft text-warn' : 'bg-accent-soft text-accent')}>
        <Icon className="size-5" />
      </span>
      <dt className="text-sm text-muted">
        {to ? (
          // The link covers the whole card.
          <Link to={to} className="after:absolute after:inset-0 after:rounded-2xl group-hover:text-accent focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent">
            {labels[name]}
          </Link>
        ) : (
          labels[name]
        )}
      </dt>
      <dd className={clsx('mt-1 font-display font-semibold wrap-break-word tabular-nums', long ? 'text-lg sm:text-xl' : 'text-3xl', urgent && 'text-warn')}>{show(name, value)}</dd>
    </div>
  );
}

const Figures = ({ values }) => (
  <dl className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
    {Object.entries(values).map(([name, value]) => (
      <Figure key={name} name={name} value={value} />
    ))}
  </dl>
);

const steps = [
  ['organization.update', '/app/settings', 'Add your company details', 'Contact information, time zone and currency.'],
  ['departments.manage', '/app/departments', 'Set up departments', 'Group people into teams and name their managers.'],
  ['members.invite', '/app/members', 'Invite your team', 'Each person gets a role that decides what they can do.'],
];

export default function Dashboard() {
  const { user, organization, role } = useSession();
  const can = useCan();
  const dashboard = useResource('/dashboard');
  const available = steps.filter(([permission]) => can(permission));
  return (
    <>
      <PageHeader title={`Hello, ${user.name}`} description={`You are working in ${organization.name} as ${role.name}.`} />
      <Today onChange={dashboard.reload} />
      <Resource of={dashboard}>
        {({ metrics, sales, delivery, billing, costs, people }) => (
          <div className="space-y-8">
            {Object.entries({ Sales: sales, Delivery: delivery, Billing: billing, Costs: costs, People: people, Workspace: metrics })
              .filter(([, values]) => values && Object.keys(values).length > 0)
              .map(([title, values], i) => (
                <section key={title} className="animate-rise" style={{ animationDelay: `${i * 60}ms` }}>
                  <h2 className="mb-3 text-lg font-semibold">{title}</h2>
                  <Figures values={values} />
                </section>
              ))}
          </div>
        )}
      </Resource>
      {available.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">Set up your workspace</h2>
          <Panel className="divide-y divide-line overflow-hidden">
            {available.map(([, to, title, text]) => (
              <Link key={to} to={to} className="group flex items-center justify-between gap-4 p-5 transition-colors hover:bg-accent-soft/50">
                <span>
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-sm text-muted">{text}</span>
                </span>
                <ArrowRight aria-hidden className="size-4 shrink-0 text-muted transition group-hover:translate-x-1 group-hover:text-accent" />
              </Link>
            ))}
          </Panel>
        </section>
      )}
    </>
  );
}
