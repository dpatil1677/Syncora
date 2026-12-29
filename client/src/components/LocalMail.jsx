import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

/**
 * On a developer's computer without a mail server, shows the link that would have been emailed.
 * Left out of the built app, and the server has nothing to show outside local development.
 */
export function LocalMail({ to }) {
  const [mail, setMail] = useState(null);
  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    const load = () => api.get('/local-mail', { params: { to } }).then(({ data }) => setMail(data), () => {});
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [to]);
  if (!import.meta.env.DEV || !mail?.url) return null;
  return (
    <div role="status" className="mb-5 rounded-xl border border-line bg-white p-4 text-sm text-ink">
      <p className="font-semibold">No email was sent</p>
      <p className="mt-1">This copy on your computer has no email service yet. Continue with the link here instead.</p>
      <a href={mail.url} className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 font-semibold text-white hover:bg-accent-dark">
        {mail.label}
      </a>
    </div>
  );
}
