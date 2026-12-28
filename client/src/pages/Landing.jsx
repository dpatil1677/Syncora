import { ArrowRight, ChartColumn, FolderKanban, ShieldCheck, Users } from 'lucide-react';
import { Link } from 'react-router';
import mark from '../assets/mark-light.svg';
import { buttonClass, Logo, useTitle } from '../components/ui.jsx';
import { useSession } from '../lib/store.js';

const modules = [
  [ChartColumn, 'Sales', 'Leads, a deal pipeline, quotations, support tickets and sales reports.'],
  [FolderKanban, 'Projects and money', 'Projects, tasks, invoices, part payments, expenses and financial reports.'],
  [Users, 'People', 'Hiring, attendance, leave and monthly payroll with salary slips.'],
  [ShieldCheck, 'Control', 'Each company’s records stay separate. Roles decide who sees what, and an audit log keeps track.'],
];

export default function Landing() {
  const { status } = useSession();
  useTitle('One workspace for customers, people and projects');
  const signedIn = status === 'signedIn';
  return (
    <div className="on-dark min-h-screen overflow-hidden bg-navy bg-[radial-gradient(60rem_40rem_at_85%_10%,rgb(98_181_179/0.28),transparent),radial-gradient(50rem_36rem_at_0%_100%,rgb(15_110_114/0.45),transparent)] text-white">
      <header className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Logo light />
        <Link to={signedIn ? '/app' : '/login'} className="inline-flex min-h-11 items-center rounded-xl border border-white/50 px-4.5 text-sm font-semibold transition hover:border-mint hover:bg-white/10">
          {signedIn ? 'Open workspace' : 'Sign in'}
        </Link>
      </header>
      <main className="mx-auto max-w-6xl px-5 pb-20 sm:px-8">
        <div className="grid items-center gap-10 py-14 lg:grid-cols-[1.25fr_1fr] lg:py-20">
          <div className="animate-rise">
            <h1 className="text-5xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl lg:text-7xl">Customers, people and projects in one place.</h1>
            <p className="mt-6 max-w-lg text-lg text-white/85">Syncora gives service companies one private workspace, from the first inquiry to the final payment.</p>
            <Link to="/register" className={buttonClass('bright', 'group mt-9 min-h-13 px-6 text-base')}>
              Create your workspace
              <ArrowRight aria-hidden className="size-5 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
          <img src={mark} alt="" width="200" height="250" className="mx-auto hidden h-96 w-auto animate-float drop-shadow-[0_24px_48px_rgb(0_0_0/0.35)] lg:block" />
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {modules.map(([Icon, name, text], i) => (
            <li
              key={name}
              style={{ animationDelay: `${150 + i * 80}ms` }}
              className="animate-rise rounded-3xl border border-white/20 bg-white/8 p-6 transition-colors hover:border-mint/70 hover:bg-white/12"
            >
              <span aria-hidden className="grid size-12 place-items-center rounded-2xl bg-mint text-navy">
                <Icon className="size-6" />
              </span>
              <h2 className="mt-5 text-xl font-semibold">{name}</h2>
              <p className="mt-2 text-sm leading-relaxed text-white/80">{text}</p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
