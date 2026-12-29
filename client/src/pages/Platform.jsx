import { useState } from 'react';
import { Badge, Button, Cell, ConfirmModal, Empty, FormError, PageHeader, Pager, Panel, Resource, Table, Tabs } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { brand } from '../brand.js';
import { formatDate, query, useAction, useResource } from '../lib/hooks.js';

const tones = { active: 'good', suspended: 'bad', pending: 'neutral' };

const VIEWS = { organizations: 'Organizations', requests: 'Requests from the site' };

export default function Platform() {
  const [view, setView] = useState('organizations');
  return (
    <>
      <PageHeader title="Platform" description={`Every organization on ${brand.name}, and requests from the public site. Organizations’ own records are not visible here.`} />
      <Tabs label="View" value={view} onChange={setView} of={VIEWS} />
      {view === 'organizations' ? <Organizations /> : <Requests />}
    </>
  );
}

const requestTones = { new: 'bad', contacted: 'good', closed: 'neutral' };
const statuses = { new: 'New', contacted: 'Contacted', closed: 'Closed' };

function Requests() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const requests = useResource(`/platform/enquiries?${query({ page, status })}`);
  const [target, setTarget] = useState(null);
  const action = useAction();
  const change = async (fn) => {
    const { ok } = await action.run(fn);
    if (!ok) return;
    setTarget(null);
    requests.reload();
  };
  return (
    <>
      <label className="mb-4 flex w-fit items-center gap-3 text-sm font-semibold">
        Status
        <select
          className="control min-w-40 font-normal"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All</option>
          {Object.entries(statuses).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </label>
      {!target && <FormError error={action.error} />}
      <Panel>
        <Resource of={requests}>
          {(data) => (
            <>
              {data.items.length === 0 && <Empty title="No requests">Demo requests and messages from the public site appear here.</Empty>}
              <ul className="divide-y divide-line">
                {data.items.map((r) => (
                  <li key={r.id} className="grid gap-4 p-5 lg:grid-cols-[1fr_auto]">
                    <div className="min-w-0 text-sm">
                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-base font-semibold wrap-anywhere">{r.name}, {r.company}</span>
                        <Badge tone={requestTones[r.status]}>{statuses[r.status]}</Badge>
                      </p>
                      <p className="mt-1 text-muted">{r.kind === 'demo' ? 'Demo request' : 'Message'}, {formatDate(r.createdAt, undefined, true)}</p>
                      <p className="mt-2 flex flex-wrap gap-x-5">
                        <a href={`mailto:${r.email}`} className="text-accent underline underline-offset-4 wrap-anywhere">{r.email}</a>
                        {r.phone && <a href={`tel:${r.phone.replace(/[^+\d]/g, '')}`} className="text-accent underline underline-offset-4">{r.phone}</a>}
                      </p>
                      {r.kind === 'demo' && (
                        <p className="mt-2">
                          Prefers {formatDate(`${r.preferredDate}T00:00:00Z`, 'UTC')}, {r.preferredTime} ({r.timezone}). Team of {r.teamSize}.
                          {r.interests?.length > 0 && ` Interested in ${r.interests.join(', ')}.`}
                        </p>
                      )}
                      {r.message && <p className="mt-2 max-w-prose whitespace-pre-line wrap-anywhere">{r.message}</p>}
                    </div>
                    <div className="flex flex-wrap items-start gap-2">
                      {r.status === 'new' && (
                        <Button variant="secondary" disabled={action.busy} onClick={() => change(() => api.patch(`/platform/enquiries/${r.id}`, { status: 'contacted' }))}>
                          Mark contacted
                        </Button>
                      )}
                      <Button variant="ghost" disabled={action.busy} onClick={() => change(() => api.patch(`/platform/enquiries/${r.id}`, { status: r.status === 'closed' ? 'new' : 'closed' }))}>
                        {r.status === 'closed' ? 'Reopen' : 'Close'}
                      </Button>
                      <Button variant="ghost" aria-label={`Delete the request from ${r.name}`} onClick={() => setTarget(r)}>Delete</Button>
                    </div>
                  </li>
                ))}
              </ul>
              <Pager {...data} onChange={setPage} />
            </>
          )}
        </Resource>
      </Panel>
      {target && (
        <ConfirmModal
          title={`Delete the request from ${target.name}?`}
          confirmLabel="Delete"
          action={action}
          onConfirm={() => change(() => api.delete(`/platform/enquiries/${target.id}`))}
          onClose={() => {
            setTarget(null);
            action.clear();
          }}
        >
          Their contact details and message are removed for good.
        </ConfirmModal>
      )}
    </>
  );
}

function Organizations() {
  const [page, setPage] = useState(1);
  const organizations = useResource(`/platform/organizations?page=${page}`);
  const [target, setTarget] = useState(null);
  const action = useAction();
  const setStatus = async (id, status) => {
    const { ok } = await action.run(() => api.patch(`/platform/organizations/${id}/status`, { status }));
    if (ok) {
      setTarget(null);
      organizations.reload();
    }
  };
  return (
    <>
      {!target && <FormError error={action.error} />}
      <Panel>
        <Resource of={organizations}>
          {(data) => (
            <>
              <Table columns={['Organization', 'Active members', 'Created', 'Status', 'Actions']}>
                {data.items.map((o) => (
                  <tr key={o.id}>
                    <Cell>
                      <span className="block font-medium">{o.name}</span>
                      <span className="block text-muted">{o.slug}</span>
                    </Cell>
                    <Cell className="tabular-nums">{o.memberCount}</Cell>
                    <Cell>{formatDate(o.createdAt)}</Cell>
                    <Cell>
                      <Badge tone={tones[o.status]}>{o.status[0].toUpperCase() + o.status.slice(1)}</Badge>
                    </Cell>
                    <Cell className="text-right">
                      {o.status === 'active' && (
                        <Button variant="ghost" aria-label={`Suspend ${o.name}`} onClick={() => setTarget(o)}>
                          Suspend
                        </Button>
                      )}
                      {o.status === 'suspended' && (
                        <Button variant="ghost" aria-label={`Reactivate ${o.name}`} disabled={action.busy} onClick={() => setStatus(o.id, 'active')}>
                          Reactivate
                        </Button>
                      )}
                    </Cell>
                  </tr>
                ))}
              </Table>
              <Pager {...data} onChange={setPage} />
            </>
          )}
        </Resource>
      </Panel>
      {target && (
        <ConfirmModal
          title={`Suspend ${target.name}?`}
          confirmLabel="Suspend"
          action={action}
          onConfirm={() => setStatus(target.id, 'suspended')}
          onClose={() => {
            setTarget(null);
            action.clear();
          }}
        >
          Its members lose access immediately. No data is deleted, and you can reactivate it later.
        </ConfirmModal>
      )}
    </>
  );
}
