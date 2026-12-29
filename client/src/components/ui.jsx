import clsx from 'clsx';
import { CircleAlert, CircleCheck, Inbox, LoaderCircle, X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { toast } from '../lib/toast.js';
import logo from '../assets/logo.svg';
import logoLight from '../assets/logo-light.svg';
import { formValues, useAction } from '../lib/hooks.js';
import { brand } from '../brand.js';

const variants = {
  primary: 'bg-accent text-white shadow-sm hover:bg-accent-dark hover:shadow-md',
  secondary: 'border border-control bg-white text-ink hover:border-accent hover:bg-accent-soft/60 hover:text-accent-dark',
  ghost: 'text-muted hover:bg-accent-soft/70 hover:text-ink',
  bright: 'bg-mint text-navy shadow-sm hover:bg-white hover:shadow-lg',
  danger: 'bg-danger text-white shadow-sm hover:bg-[#8f1d17] hover:shadow-md',
};

/** Names the browser tab, which screen readers announce after a page change. */
export const useTitle = (title) =>
  useEffect(() => {
    document.title = typeof title === 'string' ? `${title} · ${brand.name}` : brand.name;
    return () => {
      document.title = brand.name;
    };
  }, [title]);

export const buttonClass = (variant = 'primary', className) =>
  clsx(
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4.5 text-sm font-semibold transition duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-55',
    variants[variant],
    className,
  );

export function Button({ variant, busy = false, className, children, type = 'button', disabled, ...props }) {
  return (
    <button type={type} disabled={busy || disabled} aria-busy={busy || undefined} className={buttonClass(variant, className)} {...props}>
      {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

/** Label, control, hint and error, wired together for assistive technology. */
export function Field({ label, error, hint, as: Control = 'input', className, children, ...props }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      <Control
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        className={clsx('control w-full', Control === 'textarea' && 'py-2.5', props.type === 'file' && 'py-3')}
        {...props}
      >
        {children}
      </Control>
      {note && (
        <p id={`${id}-note`} className={clsx('mt-1.5 flex gap-1.5 text-sm', error ? 'animate-pop font-medium text-danger' : 'text-muted')}>
          {error && <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />}
          <span className="min-w-0">{note}</span>
        </p>
      )}
    </div>
  );
}

export function Alert({ tone = 'error', children }) {
  if (!children) return null;
  const Icon = tone === 'error' ? CircleAlert : CircleCheck;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={clsx(
        'flex animate-pop gap-2.5 rounded-xl px-3.5 py-3 text-sm',
        tone === 'error' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent-dark',
      )}
    >
      <Icon aria-hidden className="mt-px size-4.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Form-level message. Hidden when every problem is already shown next to a field. */
export const FormError = ({ error }) =>
  error && Object.keys(error.fields).length === 0 ? <Alert>{error.message}</Alert> : null;

export const Panel = ({ className, ...props }) => (
  <section className={clsx('rounded-2xl border border-line bg-white shadow-card', className)} {...props} />
);

export function Badge({ tone = 'neutral', children }) {
  const tones = {
    neutral: 'bg-[#e8eff0] text-muted',
    good: 'bg-accent-soft text-accent-dark',
    bad: 'bg-danger-soft text-danger',
  };
  return (
    <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap before:size-1.5 before:rounded-full before:bg-current', tones[tone])}>
      {children}
    </span>
  );
}

export function PageHeader({ title, description, children }) {
  useTitle(title);
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight wrap-break-word">{title}</h1>
        {description && <p className="mt-1 max-w-prose text-sm text-muted">{description}</p>}
      </div>
      {children}
    </header>
  );
}

export const Loading = ({ label = 'Loading' }) => (
  <div role="status" className="flex items-center justify-center gap-2 p-12 text-sm text-muted">
    <LoaderCircle aria-hidden className="size-4 animate-spin" />
    {label}
  </div>
);

/** Grey lines in place of content that is on its way. */
const Skeleton = () => (
  <div role="status" className="space-y-3.5 p-5">
    <span className="sr-only">Loading</span>
    {['w-2/5', 'w-full', 'w-11/12', 'w-3/4'].map((width) => (
      <div key={width} aria-hidden className={clsx('skeleton h-4', width)} />
    ))}
  </div>
);

export function Empty({ title, children }) {
  return (
    <div className="animate-rise px-6 py-12 text-center">
      <span aria-hidden className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent">
        <Inbox className="size-6" />
      </span>
      <p className="font-semibold">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{children}</p>}
    </div>
  );
}

/** Shows loading and error states for a useResource() result, then its children. */
export function Resource({ of, children }) {
  if (of.loading) return <Skeleton />;
  if (!of.data) {
    return (
      <div className="flex flex-col items-center gap-3 p-12 text-center text-sm">
        <p>{of.error?.message}</p>
        <Button variant="secondary" onClick={of.reload}>
          Try again
        </Button>
      </div>
    );
  }
  return children(of.data);
}

export function Table({ columns, children }) {
  return (
    // relative: contains the visually hidden header, which would otherwise widen the page on phones
    <div className="relative overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-paper/70 text-muted">
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col" className="px-4 py-3 font-medium whitespace-nowrap">
                {c === 'Actions' ? <span className="sr-only">{c}</span> : c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line [&>tr]:transition-colors [&>tr:hover]:bg-accent-soft/35">{children}</tbody>
      </table>
    </div>
  );
}
export const Cell = ({ className, ...props }) => <td className={clsx('px-4 py-3 align-middle', className)} {...props} />;

export function Pager({ page, limit, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages === 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
      <span className="text-muted">
        Page {page} of {pages}
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          Previous
        </Button>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  );
}

/** Native modal dialog: focus trapping and Escape come from the browser. Render it only while open. */
export function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg animate-rise rounded-3xl bg-white p-0 text-ink shadow-raised"
    >
      <div className="flex items-center justify-between gap-4 px-6 pt-5 pb-1">
        <h2 id={titleId} className="min-w-0 text-xl font-semibold wrap-break-word">
          {title}
        </h2>
        <Button variant="ghost" aria-label="Close" className="-mr-2 px-2.5" onClick={onClose}>
          <X aria-hidden className="size-4" />
        </Button>
      </div>
      <div className="px-6 pt-3 pb-6">{children}</div>
    </dialog>
  );
}

/** "Add lead" becomes "Lead added.", and anything unusual a plain "Done." */
const doneText = (label) => {
  const [, verb, rest] = /^(Add|Create|Save|Send|Record) (.+)$/.exec(label) ?? [];
  if (!verb) return 'Done.';
  const past = { Add: 'added', Create: 'created', Save: 'saved', Send: 'sent', Record: 'recorded' }[verb];
  return `${rest[0].toUpperCase()}${rest.slice(1)} ${past}.`;
};

/**
 * A dialog around one form. onSubmit gets the field values and returns the request;
 * onDone gets its response. children receives errors by field name.
 */
export function FormModal({ title, submitLabel, onClose, onSubmit, onDone, disabled, children }) {
  const action = useAction();
  const submit = async (event) => {
    const values = formValues(event);
    const { ok, result } = await action.run(() => onSubmit(values));
    if (!ok) return;
    toast(doneText(submitLabel));
    onDone(result?.data);
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError error={action.error} />
        {children(action.fields)}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={action.busy} disabled={disabled}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmModal({ title, children, confirmLabel, action, onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="mb-4 text-sm text-muted">{children}</p>
      <FormError error={action.error} />
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" busy={action.busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

/** `light` is for dark backgrounds, where the navy letters would disappear. */
export const Logo = ({ light = false }) => (
  <img src={light ? logoLight : logo} alt={brand.name} width="888" height="236" className="h-10 w-auto" />
);

/** Label and value pairs. Empty values are left out. */
export function Details({ items }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
      {items
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted">{label}</dt>
            <dd className="mt-0.5 break-words whitespace-pre-line">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function Section({ title, action, children }) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex min-h-10 items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Switches between views of one page. */
export const Tabs = ({ label, value, onChange, of }) => (
  <div role="group" aria-label={label} className="mb-5 inline-flex max-w-full flex-wrap gap-1 rounded-2xl border border-line bg-white p-1 shadow-card">
    {Object.entries(of).map(([key, text]) => (
      <button
        key={key}
        type="button"
        aria-pressed={key === value}
        onClick={() => onChange(key)}
        className={clsx(
          'min-h-10 rounded-xl px-4 text-sm font-semibold transition duration-150 active:scale-[0.97]',
          key === value ? 'bg-accent text-white shadow-sm' : 'text-muted hover:bg-accent-soft/70 hover:text-ink',
        )}
      >
        {text}
      </button>
    ))}
  </div>
);
