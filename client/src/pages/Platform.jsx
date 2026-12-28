import { useState } from 'react';
import { Badge, Button, Cell, ConfirmModal, FormError, PageHeader, Pager, Panel, Resource, Table } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formatDate, useAction, useResource } from '../lib/hooks.js';

const tones = { active: 'good', suspended: 'bad', pending: 'neutral' };

export default function Platform() {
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
      <PageHeader title="Platform" description="Every organization on Syncora. Their own records are not visible here." />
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
