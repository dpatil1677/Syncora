import { useState } from 'react';
import { Cell, PageHeader, Pager, Panel, Resource, Table } from '../components/ui.jsx';
import { formatDate, useResource } from '../lib/hooks.js';
import { useSession } from '../lib/store.js';

const sentence = (event) => {
  const text = event.replace(/[._]/g, ' ');
  return text[0].toUpperCase() + text.slice(1);
};
function detail({ event, metadata: m }) {
  if (!m) return '';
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
  const log = useResource(`/audit-logs?page=${page}`);
  return (
    <>
      <PageHeader title="Audit log" description={`Important changes, newest first. Times are in ${organization.settings.timezone}.`} />
      <Panel>
        <Resource of={log}>
          {(data) => (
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
