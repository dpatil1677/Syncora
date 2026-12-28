import { CircleCheck } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Confirmations at the bottom of the screen, also read out by screen readers. */
export function Toaster() {
  const [shown, setShown] = useState(null);
  useEffect(() => {
    const show = (e) => setShown({ id: Date.now(), message: e.detail });
    window.addEventListener('syncora:toast', show);
    return () => window.removeEventListener('syncora:toast', show);
  }, []);
  useEffect(() => {
    if (!shown) return undefined;
    const timer = setTimeout(() => setShown(null), 5000);
    return () => clearTimeout(timer);
  }, [shown]);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-5 z-50 flex justify-center">
      {shown && (
        <p key={shown.id} className="flex animate-rise items-center gap-2.5 rounded-2xl bg-navy px-5 py-3.5 text-sm font-medium text-white shadow-raised">
          <CircleCheck aria-hidden className="size-5 text-mint" />
          {shown.message}
        </p>
      )}
    </div>
  );
}
