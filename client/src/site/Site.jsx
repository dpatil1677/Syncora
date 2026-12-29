import clsx from 'clsx';
import { ChevronDown, Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, Route, Routes, useLocation, useNavigationType } from 'react-router';
import { brand } from '../brand.js';
import { buttonClass, Logo } from '../components/ui.jsx';
import { useSession } from '../lib/store.js';
import { Contact, FreeTrial, ScheduleDemo } from './forms.jsx';
import { About, Benefits, Faqs, FeaturePage, Features, GuidePage, Guides, Home, NotFound, Pricing, Sitemap, SolutionPage, Solutions } from './pages.jsx';
import { features, guides, solutions } from './content.js';
import { Closing, Wrap } from './parts.jsx';

const featureLinks = [...features.map((f) => [`/features/${f.slug}`, f.name, f.short]), ['/features', 'All features', 'Everything in one list.']];
const resourceLinks = [
  ['/guides', 'Guides', 'Short, practical articles.'],
  ['/faqs', 'Questions and answers', 'What people ask before they start.'],
  ['/solutions', 'By type of business', 'How different companies use it.'],
];

/** A button that opens a list of links. Closes on Escape, on a click elsewhere, and after a choice. */
function Dropdown({ label, links, active }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const button = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !box.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, [open]);
  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        setOpen(false);
        button.current.focus();
      }}
    >
      <button ref={button} type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={clsx(linkClass({ isActive: active }), 'gap-1')}>
        {label}
        <ChevronDown aria-hidden className={clsx('size-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className={clsx('absolute top-full left-0 z-40 mt-2 grid animate-pop gap-1 rounded-2xl border border-line bg-white p-2 shadow-raised', links.length > 4 ? 'w-[38rem] grid-cols-2' : 'w-80')}>
          {links.map(([to, name, text]) => (
            <li key={to}>
              <Link to={to} onClick={() => setOpen(false)} className="block rounded-xl px-4 py-3 transition-colors hover:bg-accent-soft/70">
                <span className="block text-sm font-semibold">{name}</span>
                <span className="mt-0.5 block text-sm text-muted">{text}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const linkClass = ({ isActive }) =>
  clsx('inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold transition-colors hover:bg-accent-soft/70 hover:text-accent-dark', isActive ? 'text-accent' : 'text-ink');

function Header() {
  const { pathname } = useLocation();
  const { status } = useSession();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const inResources = ['/guides', '/faqs', '/solutions'].some((p) => pathname.startsWith(p));
  const account = status === 'signedIn' ? ['/app', 'Open workspace'] : ['/login', 'Sign in'];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
      <Wrap className="flex h-18 items-center justify-between gap-4">
        <Link to="/" className="shrink-0">
          <Logo />
        </Link>
        <nav aria-label="Main" className="hidden items-center lg:flex">
          <Dropdown label="Features" links={featureLinks} active={pathname.startsWith('/features')} />
          <NavLink to="/benefits" className={linkClass}>Benefits</NavLink>
          <NavLink to="/pricing" className={linkClass}>Pricing</NavLink>
          <Dropdown label="Resources" links={resourceLinks} active={inResources} />
          <NavLink to="/contact" className={linkClass}>Contact</NavLink>
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          <Link to={account[0]} className={linkClass({})}>{account[1]}</Link>
          <Link to="/schedule-demo" className={buttonClass('secondary')}>Schedule a demo</Link>
          <Link to="/free-trial" className={buttonClass()}>Start free trial</Link>
        </div>
        <button type="button" aria-expanded={open} aria-label="Menu" onClick={() => setOpen(!open)} className="grid size-11 place-items-center rounded-xl hover:bg-accent-soft lg:hidden">
          {open ? <X aria-hidden /> : <Menu aria-hidden />}
        </button>
      </Wrap>
      {open && (
        <div className="max-h-[calc(100dvh-4.5rem)] animate-pop overflow-y-auto border-t border-line bg-white lg:hidden">
          <Wrap className="py-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <Link to="/free-trial" className={buttonClass()}>Start free trial</Link>
              <Link to="/schedule-demo" className={buttonClass('secondary')}>Schedule a demo</Link>
            </div>
            <nav aria-label="Main" className="mt-3 divide-y divide-line">
              {[account, ['/benefits', 'Benefits'], ['/pricing', 'Pricing'], ['/contact', 'Contact'], ['/about', 'About']].map(([to, name]) => (
                <Link key={to} to={to} className="flex min-h-12 items-center font-semibold">{name}</Link>
              ))}
              {[['Features', featureLinks], ['Resources', resourceLinks]].map(([label, links]) => (
                <details key={label} className="group">
                  <summary className="flex min-h-12 list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
                    {label}
                    <ChevronDown aria-hidden className="size-5 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="pb-3">
                    {links.map(([to, name]) => (
                      <Link key={to} to={to} className="flex min-h-11 items-center pl-4 text-muted">{name}</Link>
                    ))}
                  </div>
                </details>
              ))}
            </nav>
          </Wrap>
        </div>
      )}
    </header>
  );
}

function Footer() {
  const columns = [
    ['Features', features.map((f) => [`/features/${f.slug}`, f.name])],
    ['Discover', [['/benefits', 'Benefits'], ['/pricing', 'Pricing'], ['/solutions', 'By type of business'], ['/guides', 'Guides'], ['/faqs', 'Questions and answers']]],
    ['Company', [['/about', 'About'], ['/contact', 'Contact'], ['/schedule-demo', 'Schedule a demo'], ['/free-trial', 'Start free trial'], ['/sitemap', 'Sitemap']]],
  ];
  return (
    <footer className="on-dark border-t border-white/15 bg-navy text-white">
      <Wrap className="grid gap-10 py-14 sm:grid-cols-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="sm:col-span-3 lg:col-span-1">
          <Logo light />
          <p className="mt-4 max-w-xs text-sm text-white/80">Customers, people and projects in one place, for companies that sell their work.</p>
          {brand.email && <a href={`mailto:${brand.email}`} className="mt-3 inline-block text-sm underline underline-offset-4">{brand.email}</a>}
        </div>
        {columns.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <h2 className="font-semibold">{title}</h2>
            <ul className="mt-2 text-sm text-white/80">
              {links.map(([to, name]) => (
                <li key={to}>
                  <Link to={to} className="inline-flex min-h-9 items-center hover:text-mint hover:underline">{name}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </Wrap>
      <Wrap className="border-t border-white/15 py-5 text-sm text-white/75">© {new Date().getFullYear()} {brand.name}</Wrap>
    </footer>
  );
}

function Layout() {
  const { pathname } = useLocation();
  const how = useNavigationType();
  const main = useRef(null);
  const visited = useRef(pathname);
  useEffect(() => {
    if (visited.current === pathname) return;
    visited.current = pathname;
    // As after a real page load: start at the top, with the keyboard and screen reader in the content.
    if (how !== 'POP') window.scrollTo(0, 0);
    main.current.focus({ preventScroll: true });
  }, [pathname, how]);
  const asking = ['/contact', '/schedule-demo', '/free-trial'].includes(pathname);
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#content" className="fixed top-3 left-3 z-50 -translate-y-20 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-accent transition-transform focus:translate-y-0 focus:shadow-raised">
        Skip to content
      </a>
      <Header />
      <main ref={main} id="content" tabIndex={-1} className="flex-1 outline-none">
        <Outlet />
      </main>
      {!asking && <Closing />}
      <Footer />
    </div>
  );
}

const bySlugKey = (Page, list) =>
  function Detail() {
    const slug = useLocation().pathname.split('/')[2];
    const item = list.find((i) => i.slug === slug);
    return item ? <Page key={slug} item={item} /> : <NotFound />;
  };
const FeatureDetail = bySlugKey(FeaturePage, features);
const SolutionDetail = bySlugKey(SolutionPage, solutions);
const GuideDetail = bySlugKey(GuidePage, guides);

/** Everything people can see without an account. */
export default function Site() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="features" element={<Features />} />
        <Route path="features/:slug" element={<FeatureDetail />} />
        <Route path="benefits" element={<Benefits />} />
        <Route path="pricing" element={<Pricing />} />
        <Route path="solutions" element={<Solutions />} />
        <Route path="solutions/:slug" element={<SolutionDetail />} />
        <Route path="guides" element={<Guides />} />
        <Route path="guides/:slug" element={<GuideDetail />} />
        <Route path="faqs" element={<Faqs />} />
        <Route path="about" element={<About />} />
        <Route path="contact" element={<Contact />} />
        <Route path="schedule-demo" element={<ScheduleDemo />} />
        <Route path="free-trial" element={<FreeTrial />} />
        <Route path="sitemap" element={<Sitemap />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
