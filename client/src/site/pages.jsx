import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { brand } from '../brand.js';
import { buttonClass } from '../components/ui.jsx';
import { benefits, bySlug, control, faqs, features, guides, plans, solutions } from './content.js';
import { DemoLink, Heading, Intro, MoreLink, Note, Shot, Ticks, TrialLink, usePage, Wrap } from './parts.jsx';

const both = (
  <>
    <TrialLink />
    <DemoLink />
  </>
);
const cardLink = 'group block h-full rounded-3xl border border-line bg-white p-6 shadow-card transition hover:-translate-y-0.5 hover:border-accent hover:shadow-raised';

const Facts = ({ items }) => (
  <dl className="grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
    {items.map(([title, text]) => (
      <div key={title} className="border-t-2 border-accent pt-4">
        <dt className="font-semibold">{title}</dt>
        <dd className="mt-1.5 text-muted">{text}</dd>
      </div>
    ))}
  </dl>
);

const FeatureCards = () => (
  <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {features.map(({ slug, name, short, icon: Icon }) => (
      <li key={slug}>
        <Link to={`/features/${slug}`} className={cardLink}>
          <span aria-hidden className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent transition-colors group-hover:bg-accent group-hover:text-white">
            <Icon className="size-6" />
          </span>
          <h3 className="mt-5 text-lg font-semibold">{name}</h3>
          <p className="mt-1.5 text-muted">{short}</p>
        </Link>
      </li>
    ))}
  </ul>
);

/** One piece of work followed through the app, with a real screen for each step. */
const journey = [
  ['sales', 'Win the work', 'Leads and deals'],
  ['projects', 'Deliver it', 'Milestones and tasks'],
  ['finance', 'Get paid', 'Invoices and costs'],
  ['payroll', 'Pay your team', 'Payroll and slips'],
];
function Journey() {
  const [chosen, setChosen] = useState('sales');
  const feature = bySlug(features, chosen);
  return (
    <div className="grid gap-8 lg:grid-cols-[17rem_1fr] lg:gap-12">
      <div role="group" aria-label="Follow one job" className="grid grid-cols-2 content-start gap-2 lg:grid-cols-1">
        {journey.map(([slug, title, text]) => (
          <button
            key={slug}
            type="button"
            aria-pressed={slug === chosen}
            onClick={() => setChosen(slug)}
            className={clsx('rounded-2xl border px-4 py-3.5 text-left transition', slug === chosen ? 'border-accent bg-white shadow-card' : 'border-transparent hover:bg-white/70')}
          >
            <span className={clsx('block font-semibold', slug === chosen && 'text-accent')}>{title}</span>
            <span className="mt-0.5 block text-sm text-muted">{text}</span>
          </button>
        ))}
      </div>
      <div key={chosen} className="animate-rise">
        <Shot name={feature.shot} alt={feature.alt} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6">
          <p className="max-w-xl text-muted">{feature.intro}</p>
          <MoreLink to={`/features/${chosen}`}>{feature.name}</MoreLink>
        </div>
      </div>
    </div>
  );
}

export function Home() {
  usePage('One workspace for customers, people and projects', `${brand.name} brings sales, projects, invoices, HR and payroll together for service companies.`);
  return (
    <>
      <div className="on-dark overflow-hidden bg-navy bg-[radial-gradient(60rem_40rem_at_85%_0%,rgb(98_181_179/0.28),transparent),radial-gradient(50rem_36rem_at_0%_100%,rgb(15_110_114/0.45),transparent)] text-white">
        <Wrap className="grid items-center gap-12 py-16 lg:grid-cols-[1fr_1.15fr] lg:py-24">
          <div className="animate-rise">
            <h1 className="text-5xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl">Customers, people and projects in one place.</h1>
            <p className="mt-6 max-w-lg text-lg text-white/85">{brand.name} gives service companies one private workspace, from the first inquiry to the final payment.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <TrialLink variant="bright" />
              <DemoLink className="border-transparent" />
            </div>
            <p className="mt-4 text-sm text-white/75">No card needed.</p>
          </div>
          <Shot name="dashboard" alt="The dashboard, with leads, deals, open projects and overdue tasks" eager className="animate-rise lg:-mr-24 xl:-mr-40" />
        </Wrap>
      </div>
      <Wrap className="py-18 sm:py-24">
        <Heading text="The same record moves from sales to delivery to accounts, so nobody types it again.">Follow one job from inquiry to payday</Heading>
        <Journey />
      </Wrap>
      <div className="border-y border-line bg-white">
        <Wrap className="py-18 sm:py-24">
          <Heading text="Use all of it, or begin with the part that hurts most.">Six areas, one sign-in</Heading>
          <FeatureCards />
        </Wrap>
      </div>
      <Wrap className="py-18 sm:py-24">
        <Heading text="Salaries, prices and personal details need more than good intentions.">You decide who sees what</Heading>
        <Facts items={control} />
      </Wrap>
      <div className="border-t border-line bg-white">
        <Wrap className="py-18 sm:py-24">
          <Heading>Guides to read first</Heading>
          <GuideList items={guides.slice(0, 3)} />
          <MoreLink to="/guides" className="mt-6">All guides</MoreLink>
        </Wrap>
      </div>
    </>
  );
}

export function Features() {
  usePage('Features', 'Sales, projects, invoices, HR, payroll and recruitment features in one workspace.');
  return (
    <>
      <Intro title="Everything a service company runs on" actions={both}>Six areas that share one customer list, one team and one set of permissions.</Intro>
      <Wrap className="py-16">
        <FeatureCards />
      </Wrap>
      <div className="border-y border-line bg-white">
        <Wrap className="py-16">
          <Heading>The full list</Heading>
          <div className="gap-10 sm:columns-2 lg:columns-3">
            {features.map((f) => (
              <section key={f.slug} className="mb-10 break-inside-avoid">
                <h3 className="mb-3 text-lg font-semibold">{f.name}</h3>
                <Ticks items={f.groups.flatMap(([, points]) => points)} />
              </section>
            ))}
          </div>
        </Wrap>
      </div>
      <Wrap className="py-16">
        <Heading>In every part of the app</Heading>
        <Facts items={control} />
      </Wrap>
    </>
  );
}

export function FeaturePage({ item }) {
  usePage(item.name, item.intro);
  const next = features[(features.indexOf(item) + 1) % features.length];
  return (
    <>
      <Intro title={item.name} actions={both}>{item.intro}</Intro>
      <Wrap className="py-16">
        <Shot name={item.shot} alt={item.alt} eager className="mx-auto max-w-4xl" />
        <p className="mt-3 text-center text-sm text-muted">The real screen, with sample data.</p>
        <div className="mt-14 grid gap-x-12 gap-y-10 sm:grid-cols-2">
          {item.groups.map(([title, points]) => (
            <section key={title}>
              <h2 className="mb-4 text-xl font-semibold">{title}</h2>
              <Ticks items={points} />
            </section>
          ))}
        </div>
        {item.note && <div className="mt-12"><Note>{item.note}</Note></div>}
        <MoreLink to={`/features/${next.slug}`} className="mt-10">Next: {next.name}</MoreLink>
      </Wrap>
    </>
  );
}

export function Benefits() {
  usePage('Benefits', 'What changes when sales, projects, money and people share one system.');
  return (
    <>
      <Intro title="What changes when everyone uses the same system" actions={both}>Less copying, fewer surprises at the end of the month, and clear answers about who does what.</Intro>
      <Wrap className="py-16">
        <Facts items={benefits} />
      </Wrap>
      <div className="border-t border-line bg-white">
        <Wrap className="grid items-center gap-10 py-16 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <Heading text="Income, costs and unpaid invoices come from the records your team already keeps.">Answers without a spreadsheet</Heading>
            <MoreLink to="/features/finance">Invoices and expenses</MoreLink>
          </div>
          <Shot name="finance" alt={bySlug(features, 'finance').alt} />
        </Wrap>
      </div>
    </>
  );
}

export function Pricing() {
  usePage('Pricing', 'Plans by team size. Every plan includes every module.');
  return (
    <>
      <Intro title="One price for your team, every module included">Choose by the size of your team. Nothing is locked away in a higher plan.</Intro>
      <Wrap className="py-16">
        <ul className="grid gap-5 lg:grid-cols-3">
          {plans.map((plan) => (
            <li key={plan.slug} className={clsx('flex flex-col rounded-3xl border bg-white p-7', plan.popular ? 'border-2 border-accent shadow-raised' : 'border-line shadow-card')}>
              <h2 className="text-2xl font-semibold">{plan.name}</h2>
              <p className="mt-1 font-semibold text-accent">{plan.team}</p>
              <p className="mt-3 text-muted">{plan.text}</p>
              <p className="mt-6 mb-7 text-2xl font-semibold">
                {plan.price ?? 'Ask for a price'}
                {plan.price && plan.per && <span className="text-base font-normal text-muted"> {plan.per}</span>}
              </p>
              <Link to={plan.price ? '/free-trial' : `/contact?plan=${plan.slug}`} className={buttonClass(plan.popular ? 'primary' : 'secondary', 'mt-auto min-h-12')}>
                {plan.price ? 'Start free trial' : 'Get a price'}
                <span className="sr-only"> for {plan.name}</span>
              </Link>
            </li>
          ))}
        </ul>
        <section className="mt-16 grid gap-8 lg:grid-cols-[1fr_2fr]">
          <h2 className="text-2xl font-semibold tracking-tight">Included in every plan</h2>
          <div className="grid gap-8 sm:grid-cols-2">
            <Ticks items={features.map((f) => f.name)} />
            <Ticks items={['Roles and permissions', 'Audit log', 'Two-step verification', 'Dashboard, search and reminders', 'PDF documents and CSV export']} />
          </div>
        </section>
        <section className="mt-16 max-w-3xl">
          <h2 className="mb-4 text-2xl font-semibold tracking-tight">Questions about pricing</h2>
          <Questions items={faqs.find(([name]) => name === 'Pricing')[1]} />
        </section>
      </Wrap>
    </>
  );
}

const Questions = ({ items }) => (
  <div className="divide-y divide-line rounded-3xl border border-line bg-white shadow-card">
    {items.map(([question, answer]) => (
      <details key={question} className="group px-6">
        <summary className="flex min-h-15 list-none items-center justify-between gap-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
          {question}
          <ChevronDown aria-hidden className="size-5 shrink-0 text-accent transition-transform group-open:rotate-180" />
        </summary>
        <p className="max-w-prose pb-5 text-muted">{answer}</p>
      </details>
    ))}
  </div>
);

export function Faqs() {
  usePage('Questions and answers', `Common questions about ${brand.name}, with honest answers about what it does not do.`);
  const [search, setSearch] = useState('');
  const words = search.trim().toLowerCase();
  const shown = faqs.map(([name, items]) => [name, items.filter((qa) => qa.join(' ').toLowerCase().includes(words))]).filter(([, items]) => items.length);
  return (
    <>
      <Intro title="Questions and answers">Including the things it does not do yet.</Intro>
      <Wrap className="max-w-4xl py-14">
        <label htmlFor="faq-search" className="mb-1.5 block font-semibold">Search the questions</label>
        <input id="faq-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} className="control w-full max-w-md" />
        <p role="status" className="sr-only">{words && `${shown.reduce((n, [, items]) => n + items.length, 0)} questions found`}</p>
        {shown.map(([name, items]) => (
          <section key={name} className="mt-10">
            <h2 className="mb-4 text-2xl font-semibold tracking-tight">{name}</h2>
            <Questions items={items} />
          </section>
        ))}
        {!shown.length && <p className="mt-10 text-muted">No question matches “{search}”.</p>}
        <p className="mt-10">Something else? <Link to="/contact" className="font-semibold text-accent underline underline-offset-4">Send us your question</Link>.</p>
      </Wrap>
    </>
  );
}

const GuideList = ({ items }) => (
  <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {items.map((g) => (
      <li key={g.slug}>
        <Link to={`/guides/${g.slug}`} className={cardLink}>
          <p className="text-sm font-semibold text-accent">{g.topic}</p>
          <h3 className="mt-2 text-lg leading-snug font-semibold group-hover:text-accent-dark">{g.title}</h3>
          <p className="mt-2 text-muted">{g.summary}</p>
        </Link>
      </li>
    ))}
  </ul>
);

export function Guides() {
  usePage('Guides', 'Short, practical guides on sales, invoicing, leave and payroll for service companies.');
  return (
    <>
      <Intro title="Guides for running a service company">Short enough to read before your next meeting.</Intro>
      <Wrap className="py-16">
        <h2 className="sr-only">All guides</h2>
        <GuideList items={guides} />
      </Wrap>
    </>
  );
}

export function GuidePage({ item }) {
  usePage(item.title, item.summary);
  const feature = bySlug(features, item.feature);
  return (
    <>
      <Intro title={item.title}>{item.summary}</Intro>
      <Wrap className="py-14">
        <article className="max-w-2xl space-y-10 text-lg leading-relaxed">
          {item.body.map(([title, parts, list]) => (
            <section key={title}>
              <h2 className="mb-3 text-2xl font-semibold tracking-tight">{title}</h2>
              {list ? (
                <ol className="list-decimal space-y-3 pl-6 marker:font-semibold marker:text-accent">
                  {parts.map((p) => <li key={p} className="pl-1.5">{p}</li>)}
                </ol>
              ) : (
                parts.map((p) => <p key={p}>{p}</p>)
              )}
            </section>
          ))}
        </article>
        <div className="mt-12 flex flex-wrap gap-x-8 border-t border-line pt-6">
          <MoreLink to={`/features/${feature.slug}`}>How {brand.name} handles {feature.name.toLowerCase()}</MoreLink>
          <MoreLink to="/guides">All guides</MoreLink>
        </div>
      </Wrap>
    </>
  );
}

export function Solutions() {
  usePage('By type of business', 'How agencies, IT firms, consultants and other service companies use one workspace.');
  return (
    <>
      <Intro title="For companies that sell their work">The same tools, used a little differently in each business.</Intro>
      <Wrap className="py-16">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {solutions.map((s) => (
            <li key={s.slug}>
              <Link to={`/solutions/${s.slug}`} className={cardLink}>
                <h2 className="text-lg font-semibold group-hover:text-accent-dark">{s.name}</h2>
                <p className="mt-2 text-muted">{s.intro}</p>
              </Link>
            </li>
          ))}
        </ul>
      </Wrap>
    </>
  );
}

export function SolutionPage({ item }) {
  usePage(item.name, item.intro);
  return (
    <>
      <Intro title={`${brand.name} for ${item.name === 'IT and software' ? item.name : item.name.toLowerCase()}`} actions={both}>{item.intro}</Intro>
      <Wrap className="space-y-16 py-16">
        {item.points.map(([title, text, slug], i) => {
          const feature = bySlug(features, slug);
          return (
            <section key={title} className="grid items-center gap-8 lg:grid-cols-[1fr_1.4fr] lg:gap-14">
              <div className={clsx(i % 2 && 'lg:order-1')}>
                <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
                <p className="mt-3 text-muted">{text}</p>
                <MoreLink to={`/features/${slug}`} className="mt-3">{feature.name}</MoreLink>
              </div>
              <Shot name={feature.shot} alt={feature.alt} />
            </section>
          );
        })}
        {item.note && <Note>{item.note}</Note>}
      </Wrap>
    </>
  );
}

export function About() {
  usePage('About', `Why ${brand.name} exists and how it is built.`);
  return (
    <>
      <Intro title="Software for companies whose product is their people">Agencies, consultants and IT firms sell time, skill and trust. Their tools should connect those three.</Intro>
      <Wrap className="grid gap-12 py-16 lg:grid-cols-2">
        <section>
          <h2 className="text-2xl font-semibold tracking-tight">Why we make it</h2>
          <div className="mt-4 space-y-4 text-muted">
            <p>A small service company often runs on five tools: one for sales, one for tasks, a spreadsheet for invoices, another for leave, and email for everything between them.</p>
            <p>Each tool is fine alone. The trouble starts where they meet, because the customer, the price and the person doing the work have to be typed again. {brand.name} keeps them in one place.</p>
          </div>
        </section>
        <section>
          <h2 className="mb-4 text-2xl font-semibold tracking-tight">What we hold ourselves to</h2>
          <Ticks
            items={[
              'We say what the software does not do, before you sign up.',
              'Approvals stay with people. The software never approves money by itself.',
              'Each company’s records stay in its own workspace.',
              'Everyone should be able to use it, with a keyboard, a screen reader or a phone.',
            ]}
          />
        </section>
      </Wrap>
    </>
  );
}

export function Sitemap() {
  usePage('Sitemap', 'Every page on this site.');
  const groups = [
    ['Main pages', [['/', 'Home'], ['/benefits', 'Benefits'], ['/pricing', 'Pricing'], ['/about', 'About'], ['/contact', 'Contact'], ['/schedule-demo', 'Schedule a demo'], ['/free-trial', 'Start free trial'], ['/login', 'Sign in']]],
    ['Features', [['/features', 'All features'], ...features.map((f) => [`/features/${f.slug}`, f.name])]],
    ['By type of business', [['/solutions', 'Overview'], ...solutions.map((s) => [`/solutions/${s.slug}`, s.name])]],
    ['Resources', [['/guides', 'Guides'], ['/faqs', 'Questions and answers'], ...guides.map((g) => [`/guides/${g.slug}`, g.title])]],
  ];
  return (
    <>
      <Intro title="Sitemap" />
      <Wrap className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        {groups.map(([name, links]) => (
          <section key={name}>
            <h2 className="mb-2 text-lg font-semibold">{name}</h2>
            <ul>
              {links.map(([to, label]) => (
                <li key={to}><Link to={to} className="inline-flex min-h-10 items-center text-accent hover:underline">{label}</Link></li>
              ))}
            </ul>
          </section>
        ))}
      </Wrap>
    </>
  );
}

/** For mistyped addresses and old links. */
export function NotFound() {
  usePage('Page not found', 'This page does not exist.');
  return (
    <Wrap className="py-24 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-3 text-muted">The address may be old or mistyped.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/" className={buttonClass()}>Go to the home page</Link>
        <Link to="/app" className={buttonClass('secondary')}>Open your workspace</Link>
      </div>
    </Wrap>
  );
}
