import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { FilterSelect, Options, RecordLink, SearchBox } from '../../components/records.jsx';
import { Button, Cell, Empty, Field, FormModal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, query, useDebounced, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { Choices, withCurrent } from './Employees.jsx';
import { JOB_STATUSES, STAGES, StateBadge } from './recruiting.jsx';
import { EMPLOYMENT_TYPES, Tabs } from './shared.jsx';

export function JobModal({ job, onClose, onDone }) {
  const can = useCan();
  const departments = withCurrent(useResource(can('departments.read') ? '/departments' : null).data?.items ?? [], job?.department);
  const save = (values) => {
    const body = { ...values, departmentId: values.departmentId || null, openings: Number(values.openings) };
    return job ? api.put(`/hr/jobs/${job.id}`, body) : api.post('/hr/jobs', body);
  };
  return (
    <FormModal title={job ? 'Edit job' : 'Add job'} submitLabel={job ? 'Save changes' : 'Add job'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Job title" name="title" defaultValue={job?.title} error={errors.title} />
            <Field label="People to hire" name="openings" type="number" min={1} defaultValue={job?.openings ?? 1} error={errors.openings} />
            <Field key={departments.length} as="select" label="Department" name="departmentId" defaultValue={job?.department?.id ?? ''}>
              <option value="">No department</option>
              <Choices items={departments} />
            </Field>
            <Field as="select" label="Employment" name="employmentType" defaultValue={job?.employmentType ?? 'full_time'}>
              <Options of={EMPLOYMENT_TYPES} />
            </Field>
            <Field label="Location" name="location" defaultValue={job?.location} error={errors.location} />
            <Field as="select" label="Status" name="status" defaultValue={job?.status ?? 'open'}>
              <Options of={JOB_STATUSES} />
            </Field>
          </div>
          <Field as="textarea" rows={5} label="Description" name="description" defaultValue={job?.description} error={errors.description} />
        </>
      )}
    </FormModal>
  );
}

export function CandidateModal({ candidate, jobId, onClose, onDone }) {
  const jobs = useResource(candidate || jobId ? null : '/hr/jobs?status=open&limit=100').data?.items;
  const save = (values) => (candidate ? api.put(`/hr/candidates/${candidate.id}`, values) : api.post('/hr/candidates', { jobId, ...values }));
  return (
    <FormModal title={candidate ? 'Edit candidate' : 'Add candidate'} submitLabel={candidate ? 'Save changes' : 'Add candidate'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          {!candidate && !jobId && (
            <Field as="select" label="Job" name="jobId" error={errors.jobId && 'Choose a job'} hint={jobs?.length === 0 ? 'Add an open job first.' : undefined}>
              <option value="">Choose a job</option>
              {jobs?.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" name="name" defaultValue={candidate?.name} error={errors.name} />
            <Field label="Email" name="email" type="email" defaultValue={candidate?.email} error={errors.email} />
            <Field label="Phone" name="phone" type="tel" defaultValue={candidate?.phone} error={errors.phone} />
            <Field label="Source" name="source" placeholder="Referral, job board" defaultValue={candidate?.source} error={errors.source} />
          </div>
          <Field label="Resume link" name="resumeUrl" type="url" placeholder="https://" defaultValue={candidate?.resumeUrl} hint="A link to a file you already store. Interviewers can open it." error={errors.resumeUrl} />
          <Field as="textarea" rows={3} label="Notes" name="notes" defaultValue={candidate?.notes} hint="Only people who manage recruitment see this." error={errors.notes} />
        </>
      )}
    </FormModal>
  );
}

/** Candidates of one job, or of every job. */
export function CandidateList({ jobId, version }) {
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ stage: '', page: 1 });
  const candidates = useResource(`/hr/candidates?${query({ q: useDebounced(text), jobId, v: version, ...filter })}`);
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search candidates"
          value={text}
          onChange={(value) => {
            setText(value);
            setFilter((f) => ({ ...f, page: 1 }));
          }}
        />
        <FilterSelect label="Stage" value={filter.stage} onChange={(stage) => setFilter({ stage, page: 1 })}>
          <option value="">Any stage</option>
          <Options of={STAGES} />
        </FilterSelect>
      </div>
      <Panel>
        <Resource of={candidates}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No candidates here" />
            ) : (
              <>
                <Table columns={['Name', ...(jobId ? [] : ['Job']), 'Stage', 'Source', 'Added']}>
                  {data.items.map((c) => (
                    <tr key={c.id}>
                      <Cell className="min-w-40">
                        <RecordLink to={`/app/hr/candidates/${c.id}`}>{c.name}</RecordLink>
                        <span className="block text-muted">{c.email}</span>
                      </Cell>
                      {!jobId && <Cell>{c.job?.title}</Cell>}
                      <Cell>
                        <StateBadge of="stage" value={c.stage} />
                      </Cell>
                      <Cell>{c.source}</Cell>
                      <Cell className="whitespace-nowrap">{formatDate(c.createdAt)}</Cell>
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={(page) => setFilter((f) => ({ ...f, page }))} />
              </>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}

function JobList() {
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ status: 'open', page: 1 });
  const jobs = useResource(`/hr/jobs?${query({ q: useDebounced(text), ...filter })}`);
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search jobs"
          value={text}
          onChange={(value) => {
            setText(value);
            setFilter((f) => ({ ...f, page: 1 }));
          }}
        />
        <FilterSelect label="Status" value={filter.status} onChange={(status) => setFilter({ status, page: 1 })}>
          <option value="">Any status</option>
          <Options of={JOB_STATUSES} />
        </FilterSelect>
      </div>
      <Panel>
        <Resource of={jobs}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No jobs here">Add a job to start collecting candidates.</Empty>
            ) : (
              <>
                <Table columns={['Job', 'Department', 'Status', 'In progress', 'Hired']}>
                  {data.items.map((j) => (
                    <tr key={j.id} className="tabular-nums">
                      <Cell className="min-w-40">
                        <RecordLink to={`/app/hr/jobs/${j.id}`}>{j.title}</RecordLink>
                        <span className="block text-muted">{j.location}</span>
                      </Cell>
                      <Cell>{j.department?.name ?? 'None'}</Cell>
                      <Cell>
                        <StateBadge of="job" value={j.status} />
                      </Cell>
                      <Cell>{j.active}</Cell>
                      <Cell className="whitespace-nowrap">
                        {j.hired} of {j.openings}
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
    </>
  );
}

export default function Recruitment() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('view') === 'candidates' ? 'candidates' : 'jobs';
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Recruitment" description="Open jobs and the people who applied for them.">
        <Button onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          {tab === 'jobs' ? 'Add job' : 'Add candidate'}
        </Button>
      </PageHeader>
      <Tabs label="View" value={tab} onChange={(view) => setParams(view === 'jobs' ? {} : { view }, { replace: true })} of={{ jobs: 'Jobs', candidates: 'Candidates' }} />
      {tab === 'jobs' ? <JobList /> : <CandidateList />}
      {adding && tab === 'jobs' && <JobModal onClose={() => setAdding(false)} onDone={({ job }) => navigate(`/app/hr/jobs/${job.id}`)} />}
      {adding && tab === 'candidates' && <CandidateModal onClose={() => setAdding(false)} onDone={({ candidate }) => navigate(`/app/hr/candidates/${candidate.id}`)} />}
    </>
  );
}
