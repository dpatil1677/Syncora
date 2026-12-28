import { useState } from 'react';
import { ExportButton } from '../components/ExportButton.jsx';
import { FilterSelect } from '../components/records.jsx';
import { Cell, Empty, PageHeader, Pager, Panel, Resource, Table } from '../components/ui.jsx';
import { formatDate, query, useResource } from '../lib/hooks.js';
import { useSession } from '../lib/store.js';

const sentence = (event) => {
  const text = event.replace(/[._]/g, ' ');
  return text[0].toUpperCase() + text.slice(1);
};
function detail({ event, metadata: m }) {
  if (!m) return '';
  if (event === 'member.work_handed_over') return `${m.from} to ${m.to}: ${Object.entries(m.moved).map(([key, n]) => `${n} ${key}`).join(', ') || 'nothing'}`;
  if (event === 'member.updated') {
    const changes = [
      m.before.role !== m.after.role && `Role: ${m.before.role} to ${m.after.role}`,
      m.before.status !== m.after.status && `Status: ${m.before.status} to ${m.after.status}`,
      m.before.departmentId !== m.after.departmentId && 'Department changed',
    ];
    return changes.filter(Boolean).join(', ');
  }
  if (m.name && m.changed) return `${m.name}: ${m.changed.map((c) => sentence(c.replace(/Id$/, '').replace(/[A-Z]/g, ' $&')).toLowerCase()).join(', ')}`;
  if (m.name && m.date) return `${m.name}: ${m.date}`;
  if (m.from && m.to) return `${m.name}: ${m.from} to ${m.to}`.replaceAll('_', ' ');
  if (m.amount ?? m.total) return [m.name, m.amount ?? m.total, m.reason].filter(Boolean).join(', ');
  if (m.sentTo) return `${m.name} to ${m.sentTo}`;
  return m.email ?? m.name ?? m.after?.name ?? m.changed?.join(', ') ?? '';
}

export default function AuditLog() {
  const [page, setPage] = useState(1);
  const { organization } = useSession();
  const [filter, setFilter] = useState({ area: '', actorId: '', from: '', to: '' });
  const change = (part) => {
    setFilter((f) => ({ ...f, ...part }));
    setPage(1);
  };
  const choices = useResource('/audit-logs/filters').data ?? { areas: [], actors: [] };
  const log = useResource(`/audit-logs?${query({ ...filter, page })}`);
  return (
    <>
      <PageHeader title="Audit log" description={`Important changes, newest first. Times are in ${organization.settings.timezone}.`} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <FilterSelect label="Area" value={filter.area} onChange={(area) => change({ area })}>
          <option value="">Every area</option>
          {choices.areas.map((a) => (
            <option key={a} value={a}>
              {sentence(a)}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect label="Person" value={filter.actorId} onChange={(actorId) => change({ actorId })}>
          <option value="">Everyone</option>
          {choices.actors.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </FilterSelect>
        {['from', 'to'].map((key) => (
          <label key={key} className="flex items-center gap-2 text-sm text-muted">
            {key === 'from' ? 'From' : 'To'}
            <input type="date" value={filter[key]} onChange={(e) => change({ [key]: e.target.value })} className="control" />
          </label>
        ))}
        <ExportButton path="/audit-logs" filters={filter} name="audit-log" />
      </div>
      <Panel>
        <Resource of={log}>
          {(data) => data.items.length === 0 ? <Empty title="Nothing matches">Try other filters.</Empty> : (
            <>
              <Table columns={['When', 'Event', 'Details', 'By']}>
                {data.items.map((e) => (
                  <tr key={e.id}>
                    <Cell className="whitespace-nowrap text-muted">{formatDate(e.createdAt, organization.settings.timezone, true)}</Cell>
                    <Cell className="font-medium whitespace-nowrap">{sentence(e.event)}</Cell>
                    <Cell>{detail(e)}</Cell>
                    <Cell className="whitespace-nowrap">{e.actor ?? 'System'}</Cell>
                  </tr>
                ))}
              </Table>
              <Pager {...data} onChange={setPage} />
            </>
          )}
        </Resource>
      </Panel>
    </>
  );
}
