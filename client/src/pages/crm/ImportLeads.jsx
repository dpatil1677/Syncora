import { useMemo, useState } from 'react';
import { Alert, Button, Field, FormError, Modal } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { parseCsv } from '../../lib/files.js';
import { useAction } from '../../lib/hooks.js';
import { toMinor } from '../../lib/money.js';
import { useSession } from '../../lib/store.js';
import { toast } from '../../lib/toast.js';
import { LEAD_STATUSES } from './shared.jsx';

const MAX_ROWS = 1000;
const FIELDS = {
  name: { label: 'Name', also: ['fullname', 'contactname', 'leadname', 'contact'] },
  company: { label: 'Company', also: ['organization', 'organisation', 'account', 'companyname'] },
  email: { label: 'Email', also: ['emailaddress', 'emailid', 'mail'] },
  phone: { label: 'Phone', also: ['mobile', 'phonenumber', 'mobilenumber', 'telephone'] },
  source: { label: 'Source', also: ['leadsource'] },
  status: { label: 'Status', also: ['leadstatus'] },
  budget: { label: 'Budget', also: ['amount', 'value'] },
  requirements: { label: 'Requirements', also: ['notes', 'description', 'message'] },
};
const plain = (text) => text.toLowerCase().replace(/[^a-z]/g, '');
const guess = (headings) =>
  Object.fromEntries(Object.entries(FIELDS).map(([key, { also }]) => [key, headings.findIndex((h) => [key, ...also].includes(plain(h)))]));
// Exports put an apostrophe before text a spreadsheet could run. Take it off again.
const clean = (value) => value.replace(/^'(?=[=+\-@])/, '');
const statusOf = (value) => {
  const found = Object.entries(LEAD_STATUSES).find(([key, label]) => [plain(key), plain(label)].includes(plain(value)));
  return found && found[0] !== 'converted' ? found[0] : undefined;
};

const template = `${Object.values(FIELDS).map((f) => f.label).join(',')}\r\nAsha Rao,Rao Textiles,asha@example.com,+91 98765 43210,Website,New,50000,Needs an online shop\r\n`;

export function ImportLeads({ onClose, onDone }) {
  const { organization } = useSession();
  const { currency } = organization.settings;
  const action = useAction();
  const [file, setFile] = useState(null);
  const [problem, setProblem] = useState(null);
  const [columns, setColumns] = useState({});
  const [check, setCheck] = useState(null);

  const choose = async (event) => {
    const [picked] = event.target.files;
    setCheck(null);
    setFile(null);
    setProblem(null);
    action.clear();
    if (!picked) return;
    if (/\.(xlsx?|ods|numbers)$/i.test(picked.name)) return setProblem('This is a spreadsheet file. In your spreadsheet program choose Save as or Download, then CSV.');
    const [headings, ...rows] = parseCsv(await picked.text());
    if (!rows?.length) return setProblem('This file has no rows below its headings.');
    if (rows.length > MAX_ROWS) return setProblem(`This file has ${rows.length} rows. Split it into files of at most ${MAX_ROWS}.`);
    setColumns(guess(headings));
    return setFile({ headings, rows });
  };

  const rows = useMemo(
    () =>
      file?.rows.map((cells) => {
        const get = (key) => (columns[key] >= 0 ? clean(cells[columns[key]] ?? '') : '');
        return {
          ...Object.fromEntries(['name', 'company', 'email', 'phone', 'source', 'requirements'].map((key) => [key, get(key)])),
          status: statusOf(get('status')),
          budget: toMinor(get('budget').replace(/^\D+/, ''), currency),
        };
      }),
    [file, columns, currency],
  );
  const send = async (dryRun) => {
    const { ok, result } = await action.run(() => api.post('/crm/leads/import', { rows, dryRun }));
    if (!ok) return;
    if (dryRun) setCheck(result.data);
    else {
      toast(`${result.data.imported} ${result.data.imported === 1 ? 'lead' : 'leads'} imported.`);
      onDone();
    }
  };

  return (
    <Modal title="Import leads" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          Choose a CSV file with one lead per row and headings in the first row.{' '}
          <a className="font-medium text-accent hover:underline" download="leads-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}>
            Download a template
          </a>
        </p>
        <Field label="CSV file" type="file" accept=".csv,text/csv,.txt,.tsv" onChange={choose} error={problem} />
        <FormError error={action.error} />
        {file && !check && (
          <>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">Match your columns ({file.rows.length} rows)</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {Object.entries(FIELDS).map(([key, { label }]) => (
                  <Field key={key} as="select" label={label} value={columns[key]} onChange={(e) => setColumns((c) => ({ ...c, [key]: Number(e.target.value) }))}>
                    <option value={-1}>Not in the file</option>
                    {file.headings.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </Field>
                ))}
              </div>
            </fieldset>
            {columns.name < 0 && <Alert>Choose the column that holds the name.</Alert>}
          </>
        )}
        {check && (
          <div className="space-y-3 text-sm">
            <Alert tone={check.ready ? 'info' : 'error'}>
              {check.ready} of {rows.length} rows can be imported.
            </Alert>
            {check.duplicates.length > 0 && (
              <p>
                <strong>{check.duplicates.length} already {check.duplicates.length === 1 ? 'exists' : 'exist'}</strong> and will be skipped: {check.duplicates.slice(0, 5).map((d) => d.name).join(', ')}
                {check.duplicates.length > 5 && ' and others'}.
              </p>
            )}
            {check.errors.length > 0 && (
              <>
                <p className="font-semibold">{check.errors.length} {check.errors.length === 1 ? 'row has' : 'rows have'} problems and will be left out:</p>
                <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5" tabIndex={0} aria-label="Rows with problems">
                  {check.errors.slice(0, 50).map((e) => (
                    <li key={e.row}>
                      Lead {e.row}: {e.problems.map((p) => `${FIELDS[p.field]?.label ?? p.field}: ${p.message}`).join('. ')}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={check ? () => setCheck(null) : onClose}>
            {check ? 'Back' : 'Cancel'}
          </Button>
          {check ? (
            <Button busy={action.busy} disabled={!check.ready} onClick={() => send(false)}>
              Import {check.ready} {check.ready === 1 ? 'lead' : 'leads'}
            </Button>
          ) : (
            <Button busy={action.busy} disabled={!file || columns.name < 0} onClick={() => send(true)}>
              Check the file
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
