import clsx from 'clsx';
import {
  Banknote, Bell, Building2, CalendarCheck, CalendarDays, ChartColumn, ChartNoAxesCombined, ChevronsUpDown, CircleUser, Clock, Columns3, Contact, FileText, FolderKanban, HandCoins, IdCard, LayoutDashboard, LifeBuoy, ListTodo, LogOut, Menu, Network, ReceiptText, ScrollText,
  Settings, ShieldCheck, UserPlus, UserSearch, Users, Wallet, X,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router';
import { api, endSession } from '../lib/api.js';
import { formatDate, useResource } from '../lib/hooks.js';
import { useCan, useSession } from '../lib/store.js';
import { ErrorBoundary } from './ErrorBoundary.jsx';
import { GlobalSearch } from './GlobalSearch.jsx';
import { Toaster } from './Toaster.jsx';
import { Logo } from './ui.jsx';

const links = [
  { to: '/app', end: true, label: 'Dashboard', icon: LayoutDashboard },
  { to: '/app/crm/leads', label: 'Leads', icon: UserSearch, permission: 'crm.read' },
  { to: '/app/crm/deals', label: 'Deals', icon: Columns3, permission: 'crm.read' },
  { to: '/app/crm/quotations', label: 'Quotations', icon: FileText, permission: 'crm.read' },
  { to: '/app/crm/activities', label: 'Activities', icon: CalendarCheck, permission: 'crm.read' },
  { to: '/app/crm/customers', label: 'Customers', icon: Contact, permission: 'crm.read' },
  { to: '/app/crm/tickets', label: 'Tickets', icon: LifeBuoy, permission: 'crm.read' },
  { to: '/app/crm/reports', label: 'Sales report', icon: ChartColumn, permission: 'crm.read' },
  { to: '/app/erp/projects', label: 'Projects', icon: FolderKanban, permission: ['erp.projects', 'erp.billing'] },
  { to: '/app/erp/tasks', label: 'Tasks', icon: ListTodo, permission: ['erp.tasks', 'erp.projects'] },
  { to: '/app/erp/invoices', label: 'Invoices', icon: ReceiptText, permission: ['erp.billing', 'erp.projects'] },
  { to: '/app/erp/payments', label: 'Payments', icon: Banknote, permission: 'erp.billing' },
  { to: '/app/erp/expenses', label: 'Expenses', icon: Wallet, permission: ['erp.expenses', 'erp.expenses.approve'] },
  { to: '/app/erp/reports', label: 'Financial report', icon: ChartNoAxesCombined, permission: 'erp.reports' },
  { to: '/app/hr/me', label: 'My profile', icon: CircleUser, permission: 'hr.self' },
  { to: '/app/hr/attendance', label: 'Attendance', icon: Clock, permission: ['hr.self', 'hr.manage'] },
  { to: '/app/hr/leave', label: 'Leave', icon: CalendarDays, permission: ['hr.self', 'hr.manage'] },
  { to: '/app/hr/payslips', label: 'Salary slips', icon: ScrollText, permission: 'hr.self' },
  { to: '/app/hr/recruitment', label: 'Recruitment', icon: UserPlus, permission: 'hr.recruit' },
  { to: '/app/hr/employees', label: 'Employees', icon: IdCard, permission: 'hr.manage' },
  { to: '/app/hr/payroll', label: 'Payroll', icon: HandCoins, permission: ['hr.salary', 'hr.payroll.approve'] },
  { to: '/app/members', label: 'Members', icon: Users, permission: 'members.read' },
  { to: '/app/departments', label: 'Departments', icon: Network, permission: 'departments.read' },
  { to: '/app/roles', label: 'Roles', icon: ShieldCheck, permission: 'roles.read' },
  { to: '/app/audit', label: 'Audit log', icon: ScrollText, permission: 'audit.read' },
  { to: '/app/settings', label: 'Settings', icon: Settings, permission: 'organization.update' },
];

const SECTIONS = { crm: 'Sales', erp: 'Delivery and money', hr: 'People', admin: 'Workspace' };
const sectionOf = (to) => (to === '/app' ? 'home' : (/^\/app\/(crm|erp|hr)/.exec(to)?.[1] ?? 'admin'));

const navClass = ({ isActive }) =>
  clsx(
    'group flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition duration-150',
    isActive ? 'bg-mint font-semibold text-navy' : 'text-white/80 hover:bg-white/10 hover:text-white',
  );

function Notifications() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const { data, reload } = useResource('/notifications');
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !box.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  useEffect(() => {
    setOpen(false);
    reload();
  }, [pathname, reload]);

  const readAll = () => api.post('/notifications/read-all').then(reload, () => {});
  const markRead = (n) => {
    setOpen(false);
    if (!n.read) api.post(`/notifications/${n.id}/read`).then(reload, () => {});
  };
  const unread = data?.unread ?? 0;
  return (
    <div ref={box} className="relative" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        onClick={() => setOpen(!open)}
        className="relative grid size-11 place-items-center rounded-xl border border-line bg-white text-muted shadow-card transition hover:border-accent hover:text-accent"
      >
        <Bell aria-hidden className="size-5" />
        {unread > 0 && <span className="absolute top-2 right-2 size-2.5 rounded-full border-2 border-white bg-danger" />}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] origin-top-right animate-pop overflow-hidden rounded-2xl border border-line bg-white shadow-raised">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <h2 className="text-sm font-semibold">Notifications</h2>
            {unread > 0 && (
              <button type="button" onClick={readAll} className="text-sm font-medium text-accent hover:underline">
                Mark all as read
              </button>
            )}
          </div>
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {data?.items.map((n) => (
              <li key={n.id} className={clsx('px-4 py-3 text-sm', !n.read && 'bg-accent-soft/60')}>
                {n.link ? (
                  <Link to={n.link} className="font-medium hover:underline" onClick={() => markRead(n)}>
                    {n.message}
                  </Link>
                ) : (
                  n.message
                )}
                <span className="mt-0.5 block text-xs text-muted">{formatDate(n.createdAt, undefined, true)}</span>
              </li>
            ))}
            {!data?.items.length && <li className="px-4 py-8 text-center text-sm text-muted">Nothing new.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Resolves to whether the session ended. */
export async function signOut() {
  try {
    await api.post('/auth/logout');
  } catch (err) {
    // Only report signed out when the server ended the session, or already had.
    if (err.response?.status !== 401) {
      window.alert('Could not sign out. Check your connection and try again.');
      return false;
    }
  }
  endSession();
  return true;
}

export default function AppShell() {
  const { user, organization, role } = useSession();
  const can = useCan();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const main = useRef(null);
  const visited = useRef(pathname);
  const how = useNavigationType();
  useEffect(() => {
    setMenuOpen(false);
    if (visited.current === pathname) return;
    visited.current = pathname;
    // As after a real page load: start at the top, with the keyboard and screen reader in the content.
    if (how !== 'POP') window.scrollTo(0, 0);
    main.current.focus({ preventScroll: true });
  }, [pathname, how]);

  const blocked = organization?.settings.requireTwoStep && !user.twoStep;
  const usable = organization?.status === 'active' && role && !blocked;
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16.5rem_1fr]">
      <a href="#content" className="fixed top-3 left-3 z-50 -translate-y-20 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-accent shadow-raised transition-transform focus:translate-y-0">
        Skip to content
      </a>
      <aside className="on-dark sticky top-0 z-30 bg-navy lg:flex lg:h-screen lg:flex-col">
        <div className="flex h-16 shrink-0 items-center justify-between px-5">
          <Link to="/app">
            <Logo light />
          </Link>
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-label="Menu"
            className="grid size-11 place-items-center rounded-xl text-white hover:bg-white/10 lg:hidden"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
        <div className={clsx('max-h-[calc(100dvh-4rem)] flex-1 flex-col overflow-y-auto px-3 pb-4 [scrollbar-color:rgb(255_255_255/0.25)_transparent] [scrollbar-width:thin] lg:flex lg:max-h-none', menuOpen ? 'flex animate-pop lg:animate-none' : 'hidden')}>
          <Link
            to="/workspaces"
            className="mb-5 flex items-center justify-between gap-2 rounded-xl border border-white/25 bg-white/5 px-3 py-2.5 text-white transition hover:border-mint hover:bg-white/10"
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{organization?.name ?? 'No workspace'}</span>
              <span className="block truncate text-xs text-white/75">{role?.name ?? 'Choose a workspace'}</span>
            </span>
            <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-white/75" />
          </Link>
          <nav aria-label="Main" className="space-y-1">
            {usable &&
              links
                .filter((l) => !l.permission || [l.permission].flat().some(can))
                .map(({ to, end, label, icon: Icon }, i, shown) => (
                  <Fragment key={to}>
                    {sectionOf(to) !== 'home' && sectionOf(to) !== sectionOf(shown[i - 1]?.to ?? '/app') && (
                      <h2 className="px-3 pt-5 pb-1 text-xs font-medium text-white/65">{SECTIONS[sectionOf(to)]}</h2>
                    )}
                    <NavLink to={to} end={end} className={navClass}>
                      <Icon aria-hidden className="size-4.5 transition-transform group-hover:scale-110" />
                      {label}
                    </NavLink>
                  </Fragment>
                ))}
            {user.isSuperAdmin && (
              <NavLink to="/platform" className={navClass}>
                <Building2 aria-hidden className="size-4.5" />
                Platform
              </NavLink>
            )}
          </nav>
          <div className="mt-6 flex items-center gap-1 border-t border-white/20 pt-4 lg:mt-auto">
            <NavLink to="/account" className={(s) => clsx(navClass(s), 'min-w-0 flex-1')}>
              <span className="min-w-0 py-1.5">
                <span className="block truncate">{user.name}</span>
                <span className="block truncate text-xs font-normal opacity-80">{user.email}</span>
              </span>
            </NavLink>
            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={async () => {
                // Drops the remembered page, so the next person to sign in starts on their dashboard.
                if (await signOut()) navigate('/login', { replace: true, state: null });
              }}
              className="grid size-11 shrink-0 place-items-center rounded-xl text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              <LogOut aria-hidden className="size-4.5" />
            </button>
          </div>
        </div>
      </aside>
      <main ref={main} id="content" tabIndex={-1} className="min-w-0 px-4 py-6 outline-none sm:px-8">
        <Toaster />
        <div className="mx-auto max-w-6xl">
          {usable && (
            <div className="relative z-20 -mt-2 mb-4 flex items-center justify-between gap-3">
              <GlobalSearch key={`search-${organization.id}`} />
              <Notifications key={organization.id} />
            </div>
          )}
          {/* Plays again on each page without loading the page twice. */}
          <div key={pathname} className="animate-rise">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </div>
      </main>
    </div>
  );
}
