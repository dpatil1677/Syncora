import clsx from 'clsx';
import { LoaderCircle, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { query, useDebounced, useResource } from '../lib/hooks.js';

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** Finds records across every module the person can open. Follows the ARIA combobox pattern. */
export function GlobalSearch() {
  const navigate = useNavigate();
  const id = useId();
  const input = useRef(null);
  const box = useRef(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = useDebounced(text.trim(), 200);
  const ready = q.length >= 2;
  const { data, error, loading } = useResource(ready ? `/search?${query({ q })}` : null);
  const groups = ready ? (data?.groups ?? []) : [];
  const items = groups.flatMap((g) => g.items);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    const onPointer = (e) => !box.current?.contains(e.target) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, []);

  const go = (item) => {
    setOpen(false);
    setText('');
    setActive(-1);
    navigate(item.link);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'Enter' && items.length) {
      e.preventDefault();
      go(items[Math.max(active, 0)]);
    } else if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setOpen(true);
      const next = active + (e.key === 'ArrowDown' ? 1 : -1);
      setActive((next + items.length) % items.length);
    }
  };
  const shown = open && ready;
  const status = error?.message ?? (loading ? 'Searching' : items.length ? `${items.length} results` : 'Nothing found.');
  return (
    <div ref={box} role="search" className="relative min-w-0 flex-1 sm:max-w-md" onBlur={(e) => e.relatedTarget && !box.current.contains(e.relatedTarget) && setOpen(false)}>
      <Search aria-hidden className="absolute top-3.5 left-3.5 size-4 text-muted" />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search everything"
        aria-expanded={shown && items.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={shown && items[active] ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        maxLength={100}
        placeholder={`Search everything (${isMac ? '⌘' : 'Ctrl '}K)`}
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className="control w-full pl-10"
      />
      <span role="status" className="sr-only">
        {shown ? status : ''}
      </span>
      {shown && (
        <div className="absolute inset-x-0 z-20 mt-2 max-h-[70vh] animate-pop overflow-y-auto rounded-2xl border border-line bg-white py-2 shadow-raised">
          {items.length === 0 && (
            <p className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-muted">
              {loading && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
              {status}
            </p>
          )}
          <div role="listbox" id={`${id}-list`} aria-label="Results">
            {groups.map((group) => (
              <div key={group.label} role="group" aria-label={group.label}>
                <p aria-hidden className="px-4 pt-2 pb-1 text-xs font-semibold text-muted">
                  {group.label}
                </p>
                {group.items.map((item) => {
                  const index = items.indexOf(item);
                  return (
                    <div
                      key={item.id}
                      id={`${id}-${index}`}
                      role="option"
                      aria-selected={index === active}
                      onPointerMove={() => index !== active && setActive(index)}
                      onClick={() => go(item)}
                      className={clsx('flex min-h-10 cursor-pointer items-center justify-between gap-3 px-4 text-sm', index === active && 'bg-accent-soft')}
                    >
                      <span className="truncate font-medium">{item.title}</span>
                      <span className="shrink-0 truncate text-muted">{item.detail}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
