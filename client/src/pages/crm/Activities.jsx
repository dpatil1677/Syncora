import { useState } from 'react';
import { Empty, PageHeader, Pager, Panel, Resource } from '../../components/ui.jsx';
import { query, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { ActivityRows } from './ActivityList.jsx';
import { FilterSelect, Options } from './shared.jsx';

export default function Activities() {
  const can = useCan();
  const [filter, setFilter] = useState({ view: 'open', who: 'me', page: 1 });
  const activities = useResource(`/crm/activities?${query(filter)}`);
  const set = (change) => setFilter((f) => ({ ...f, page: 1, ...change }));
  return (
    <>
      <PageHeader title="Activities" description="Calls, meetings and follow-ups. Add new ones from a lead, deal or customer." />
      <div className="mb-4 flex flex-wrap gap-3">
        <FilterSelect label="Show" value={filter.view} onChange={(view) => set({ view })}>
          <Options of={{ open: 'To do', overdue: 'Overdue', done: 'Completed' }} />
        </FilterSelect>
        {can('crm.all') && (
          <FilterSelect label="Assigned to" value={filter.who} onChange={(who) => set({ who })}>
            <Options of={{ me: 'Assigned to me', everyone: 'Everyone' }} />
          </FilterSelect>
        )}
      </div>
      <Panel>
        <Resource of={activities}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title={filter.view === 'done' ? 'Nothing completed yet' : 'Nothing to do here'} />
            ) : (
              <>
                <ActivityRows items={data.items} onChange={activities.reload} showAbout />
                <Pager {...data} onChange={(page) => set({ page })} />
              </>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}
