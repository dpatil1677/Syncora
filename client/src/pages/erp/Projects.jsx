import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { FilterSelect, Options, RecordLink, SearchBox } from '../../components/records.jsx';
import { Badge, Button, Cell, Empty, Field, FormModal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { formatDate, query, useDebounced, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { useCan } from '../../lib/store.js';
import { PersonField, PROJECT_STATUSES, ProjectBadge } from './shared.jsx';

function ProjectFields({ project, errors }) {
  const can = useCan();
  return (
    <>
      {can('erp.projects.all') && <PersonField role="manager" label="Project manager" name="managerId" current={project?.manager} error={errors.managerId} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start date" name="startDate" type="date" defaultValue={project?.startDate ?? ''} error={errors.startDate} />
        <Field label="Deadline" name="dueDate" type="date" defaultValue={project?.dueDate ?? ''} error={errors.dueDate} />
      </div>
      <Field as="textarea" rows={4} label="Description" name="description" defaultValue={project?.description} error={errors.description} />
    </>
  );
}
const toBody = ({ managerId, startDate, dueDate, ...values }) => ({
  ...values,
  startDate: startDate || null,
  dueDate: dueDate || null,
  ...(managerId && { managerId }),
});

export function EditProjectModal({ project, onClose, onDone }) {
  return (
    <FormModal title="Edit project" submitLabel="Save changes" onClose={onClose} onSubmit={(values) => api.put(`/erp/projects/${project.id}`, toBody(values), editing(project))} onDone={onDone}>
      {(errors) => (
        <>
          <Field label="Name" name="name" defaultValue={project.name} error={errors.name} />
          <ProjectFields project={project} errors={errors} />
        </>
      )}
    </FormModal>
  );
}

/** Starts a project from a won deal. `initial` preselects one. */
function NewProjectModal({ deals, initial, onClose, onDone }) {
  const [dealId, setDealId] = useState(deals.some((d) => d.id === initial) ? initial : '');
  const deal = deals.find((d) => d.id === dealId);
  return (
    <FormModal title="New project" submitLabel="Create project" disabled={!deal} onClose={onClose} onSubmit={(values) => api.post('/erp/projects', toBody(values))} onDone={onDone}>
      {(errors) => (
        <>
          <Field as="select" label="Won deal" name="dealId" value={dealId} onChange={(e) => setDealId(e.target.value)} error={errors.dealId}>
            <option value="">Choose a deal</option>
            {deals.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}, {d.customer} ({formatMoney(d.amount, d.currency)})
              </option>
            ))}
          </Field>
          <Field key={dealId} label="Name" name="name" defaultValue={deal?.title} error={errors.name} />
          <ProjectFields errors={errors} />
        </>
      )}
    </FormModal>
  );
}

function Progress({ done, total }) {
  if (total === 0) return <span className="text-muted">No tasks</span>;
  return (
    <span className="whitespace-nowrap tabular-nums">
      {done} of {total} done
    </span>
  );
}

export default function Projects() {
  const can = useCan();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('deal');
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ status: 'open', page: 1 });
  const [adding, setAdding] = useState(Boolean(wanted));
  const projects = useResource(`/erp/projects?${query({ q: useDebounced(text), ...filter })}`);
  const ready = useResource(can('erp.projects') ? '/erp/projects/ready-deals' : null);
  const deals = ready.data?.items ?? [];
  const close = () => {
    setAdding(false);
    setParams({}, { replace: true });
  };
  return (
    <>
      <PageHeader title="Projects" description="Work for customers, started from won deals.">
        {can('erp.projects') && (
          <Button disabled={deals.length === 0} onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            New project
          </Button>
        )}
      </PageHeader>
      {ready.data && (
        <p className="mb-4 text-sm text-muted">
          {deals.length === 0 && 'Every won deal has a project. Win a deal to start another.'}
          {deals.length > 0 && `${deals.length} won ${deals.length === 1 ? 'deal is' : 'deals are'} ready to start.`}
        </p>
      )}
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search projects"
          value={text}
          onChange={(value) => {
            setText(value);
            setFilter((f) => ({ ...f, page: 1 }));
          }}
        />
        <FilterSelect label="Status" value={filter.status} onChange={(status) => setFilter({ status, page: 1 })}>
          <option value="open">Not finished</option>
          <Options of={PROJECT_STATUSES} />
          <option value="">Any status</option>
        </FilterSelect>
      </div>
      <Panel>
        <Resource of={projects}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No projects here">Try another filter, or start a project from a won deal.</Empty>
            ) : (
              <>
                <Table columns={['Project', 'Customer', 'Status', 'Tasks', 'Manager', 'Deadline']}>
                  {data.items.map((p) => (
                    <tr key={p.id}>
                      <Cell className="min-w-48">
                        <RecordLink to={`/app/erp/projects/${p.id}`}>{p.name}</RecordLink>
                        <span className="block text-muted">{p.number}</span>
                      </Cell>
                      <Cell>{p.customer?.name}</Cell>
                      <Cell>
                        <ProjectBadge status={p.status} />
                      </Cell>
                      <Cell>
                        <Progress {...p.tasks} />
                      </Cell>
                      <Cell>{p.manager?.name}</Cell>
                      <Cell className="whitespace-nowrap">
                        {p.dueDate && formatDate(p.dueDate, 'UTC')} {p.overdue && <Badge tone="bad">Overdue</Badge>}
                      </Cell>
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={(page) => setFilter((f) => ({ ...f, page }))} />
              </>
            )
          }
        </Resource>
      </Panel>
      {adding && ready.data && <NewProjectModal deals={deals} initial={wanted} onClose={close} onDone={({ project }) => navigate(`/app/erp/projects/${project.id}`)} />}
    </>
  );
}
