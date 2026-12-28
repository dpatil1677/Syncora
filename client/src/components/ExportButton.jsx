import { Download } from 'lucide-react';
import { useState } from 'react';
import { download, downloadProblem } from '../lib/files.js';
import { query } from '../lib/hooks.js';
import { useCan } from '../lib/store.js';
import { toast } from '../lib/toast.js';
import { Button } from './ui.jsx';

/** Downloads everything the current filters match, not only the page on screen. */
export function ExportButton({ path, filters = {}, name }) {
  const can = useCan();
  const [busy, setBusy] = useState(false);
  if (!can('data.export')) return null;
  const run = async () => {
    setBusy(true);
    try {
      await download(`${path}?${query({ ...filters, format: 'csv' })}`, `${name}.csv`);
      toast('Download ready.');
    } catch (error) {
      toast(downloadProblem(error), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="secondary" busy={busy} onClick={run}>
      {!busy && <Download aria-hidden className="size-4" />}
      Export CSV
    </Button>
  );
}
