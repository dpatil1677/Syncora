// The look shared by the pages people see before they are signed in.
import clsx from 'clsx';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import mountains from '../assets/login-mountains.webp';
import { Logo, useTitle } from './ui.jsx';

export function GlassPage({ title, intro, children, footer }) {
  useTitle(title);
  return (
    <div className="glass-page relative isolate flex min-h-dvh items-center justify-center px-4 py-20">
      <img src={mountains} alt="" className="fixed inset-0 -z-10 size-full object-cover object-[22%_50%] sm:object-center" />
      <header className="absolute top-5 left-5 sm:left-8">
        <Link to="/" className="block">
          <Logo />
        </Link>
      </header>
      <main className="w-full max-w-[26.5rem] animate-rise rounded-[3rem] bg-white/30 px-7 py-12 shadow-[0_8px_40px_rgb(18_53_43/0.12)] backdrop-blur-xl sm:rounded-[3.5rem] sm:px-12 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-wide wrap-break-word">{title}</h1>
        {intro && <p className="mt-2 tracking-wide wrap-break-word">{intro}</p>}
        <div className="mt-9">{children}</div>
        {footer && <p className="mt-5 text-center text-sm">{footer}</p>}
      </main>
    </div>
  );
}

export const GlassLink = (props) => <Link className="font-medium underline-offset-4 hover:underline" {...props} />;

export const pillClass =
  'mx-auto flex h-12 w-full max-w-64 items-center justify-center gap-2 rounded-full bg-[#ecd5cf] font-medium tracking-wide uppercase shadow-sm transition duration-150 hover:bg-[#f5e4df] hover:shadow-md active:scale-[0.97] disabled:opacity-60';

export const PillButton = ({ busy, children, type = 'submit', ...props }) => (
  <button type={type} disabled={busy} className={pillClass} {...props}>
    {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
    {children}
  </button>
);

/** Label above a single underline. Passwords get a button that shows them. */
export function LineField({ label, error, hint, type = 'text', ...props }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const note = error ?? hint;
  const Toggle = visible ? Eye : EyeOff;
  return (
    <div>
      <label htmlFor={id} className="block font-light tracking-wide">
        {label}
      </label>
      <div className={clsx('flex items-center border-b focus-within:border-b-2', error ? 'border-danger' : 'border-ink/60')}>
        <input
          id={id}
          type={visible ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          className="line-input h-9 min-w-0 flex-1 bg-transparent outline-none"
          {...props}
        />
        {type === 'password' && (
          <button
            type="button"
            aria-label={visible ? 'Hide password' : 'Show password'}
            onClick={() => setVisible(!visible)}
            className="-mr-1.5 rounded-full p-1.5"
          >
            <Toggle aria-hidden className="size-5" />
          </button>
        )}
      </div>
      {note && (
        <p id={`${id}-note`} className={clsx('mt-1 text-sm', error && 'font-medium text-danger')}>
          {note}
        </p>
      )}
    </div>
  );
}
