import clsx from 'clsx';
import { ArrowRight, Check, Info } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { buttonClass, useTitle } from '../components/ui.jsx';

const shots = import.meta.glob('../assets/shots/*.webp', { eager: true, import: 'default' });

/** Tab title and the description that search engines show. */
export function usePage(title, description) {
  useTitle(title);
  useEffect(() => {
    const tag = document.querySelector('meta[name="description"]');
    const before = tag.content;
    tag.content = description;
    return () => {
      tag.content = before;
    };
  }, [description]);
}

export const Wrap = ({ className, ...props }) => <div className={clsx('mx-auto w-full max-w-6xl px-5 sm:px-8', className)} {...props} />;

export function Intro({ title, children, actions }) {
  return (
    <div className="border-b border-line bg-white">
      <Wrap className="py-14 sm:py-18">
        <h1 className="max-w-3xl text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">{title}</h1>
        {children && <p className="mt-5 max-w-2xl text-lg text-muted">{children}</p>}
        {actions && <div className="mt-8 flex flex-wrap gap-3">{actions}</div>}
      </Wrap>
    </div>
  );
}

export const Heading = ({ children, text }) => (
  <div className="mb-9 max-w-2xl">
    <h2 className="text-3xl font-semibold tracking-tight text-balance">{children}</h2>
    {text && <p className="mt-3 text-muted">{text}</p>}
  </div>
);

export const TrialLink = ({ variant = 'primary', className }) => (
  <Link to="/free-trial" className={buttonClass(variant, clsx('min-h-12 px-5.5', className))}>
    Start free trial
  </Link>
);
export const DemoLink = ({ className, to = '/schedule-demo' }) => (
  <Link to={to} className={buttonClass('secondary', clsx('min-h-12 px-5.5', className))}>
    Schedule a demo
  </Link>
);
export const MoreLink = ({ className, children, ...props }) => (
  <Link className={clsx('group inline-flex min-h-11 items-center gap-1.5 font-semibold text-accent hover:text-accent-dark', className)} {...props}>
    {children}
    <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-1" />
  </Link>
);

/** A picture of the app itself, taken with sample data. */
export const Shot = ({ name, alt, className, eager = false }) => (
  <figure className={className}>
    <img
      src={shots[`../assets/shots/${name}.webp`]}
      alt={alt}
      width="1120"
      height="700"
      loading={eager ? 'eager' : 'lazy'}
      className="h-auto w-full rounded-2xl border border-line bg-paper shadow-raised"
    />
  </figure>
);

export const Ticks = ({ items }) => (
  <ul className="space-y-2.5">
    {items.map((item) => (
      <li key={item} className="flex gap-2.5">
        <Check aria-hidden className="mt-1 size-4 shrink-0 text-accent" strokeWidth={3} />
        <span>{item}</span>
      </li>
    ))}
  </ul>
);

export const Note = ({ children }) => (
  <p className="flex max-w-3xl gap-3 rounded-2xl bg-accent-soft px-5 py-4 text-sm text-accent-dark">
    <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
    <span>{children}</span>
  </p>
);

export const Closing = () => (
  <section className="on-dark bg-navy text-white">
    <Wrap className="flex flex-wrap items-center justify-between gap-8 py-14">
      <div className="max-w-xl">
        <h2 className="text-3xl font-semibold tracking-tight text-balance">See it with your own work</h2>
        <p className="mt-3 text-white/80">Create a workspace now, or let us show you around first.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <TrialLink variant="bright" />
        <DemoLink className="border-transparent" />
      </div>
    </Wrap>
  </section>
);
