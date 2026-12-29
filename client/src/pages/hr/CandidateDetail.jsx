import { useState } from 'react';
import { useNavigate } from 'react-router';
import { BackLink, FilterSelect, Options, RecordLink } from '../../components/records.jsx';
import { Alert, Button, Cell, ConfirmModal, Details, Empty, Field, FormModal, PageHeader, Panel, Resource, Section, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, useAction, useResource } from '../../lib/hooks.js';
import { useCan, useSession } from '../../lib/store.js';
import { Choices, RoleField } from './Employees.jsx';
import { ResultModal } from './Interviews.jsx';
import { OfferModal, OfferPanel } from './Offers.jsx';
import { STAGES, StateBadge, WebLink } from './recruiting.jsx';
import { CandidateModal } from './Recruitment.jsx';
import { useClock } from './shared.jsx';
import { brand } from '../../brand.js';

// Hiring sets its own stage.
const { hired: _hired, ...MOVABLE } = STAGES;
const ENDINGS = { rejected: 'Reject this candidate?', withdrawn: 'Record that they withdrew?' };

function InterviewModal({ candidate, onClose, onDone }) {
  const { today } = useClock();
  const members = (useResource('/members').data?.items ?? []).filter((m) => m.status === 'active');
  return (
    <FormModal title={`Interview ${candidate.name}`} submitLabel="Schedule interview" onClose={onClose} onSubmit={(values) => api.post(`/hr/candidates/${candidate.id}/interviews`, values)} onDone={onDone}>
      {(errors) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" name="date" type="date" defaultValue={today} error={errors.date} />
            <Field label="Time" name="time" type="time" defaultValue="11:00" error={errors.time} />
          </div>
          <Field as="select" label="Interviewer" name="interviewerId" defaultValue="" error={errors.interviewerId && 'Choose an active member'} hint="They are told in the app, and find it on their profile page.">
            <option value="">Choose a member</option>
            {members.map((m) => (
              <option key={m.id} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Field>
          <Field label="Room or video link" name="place" error={errors.place} />
          <p className="text-sm text-muted">{brand.name} does not contact the candidate. Agree the time with them yourself.</p>
        </>
      )}
    </FormModal>
  );
}

function HireModal({ candidate, onClose, onDone }) {
  const can = useCan();
  const offer = candidate.offers.find((o) => o.status === 'accepted');
  const managers = useResource('/hr/employees?limit=100&status=active').data?.items ?? [];
  const [setSalary, setSetSalary] = useState(true);
  const save = ({ email, roleId, managerId, joinedOn }) =>
    api.post(`/hr/candidates/${candidate.id}/hire`, { email, joinedOn, roleId: roleId || undefined, managerId: managerId || null, setSalary });
  return (
    <FormModal title={`Hire ${candidate.name}`} submitLabel="Create employee" onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <p className="text-sm text-muted">
            Creates the employee record as {offer.designation}, and emails an invitation to join this workspace.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email for their account" name="email" type="email" defaultValue={candidate.email} error={errors.email} />
            <RoleField error={errors.roleId} />
            <Field label="Joins on" name="joinedOn" type="date" defaultValue={offer.joinsOn} error={errors.joinedOn} />
            <Field as="select" label="Reports to" name="managerId" error={errors.managerId}>
              <option value="">Nobody</option>
              <Choices items={managers} />
            </Field>
          </div>
          {can('hr.salary') && (
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" checked={setSalary} onChange={(e) => setSetSalary(e.target.checked)} />
              Use the pay in the offer as their salary
            </label>
          )}
        </>
      )}
    </FormModal>
  );
}

function Interviews({ candidate, canSchedule, onChange }) {
  const { timezone } = useSession().organization.settings;
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const done = () => {
    close();
    onChange();
  };
  return (
    <Section
      title="Interviews"
      action={
        canSchedule && (
          <Button variant="secondary" onClick={() => setDialog({ type: 'new' })}>
            Schedule interview
          </Button>
        )
      }
    >
      <Panel>
        {candidate.interviews.length === 0 ? (
          <Empty title="No interviews yet" />
        ) : (
          <Table columns={['When', 'Interviewer', 'Result', 'Actions']}>
            {candidate.interviews.map((i) => (
              <tr key={i.id} className="align-top">
                <Cell>
                  <span className="whitespace-nowrap">{formatDate(i.at, timezone, true)}</span>
                  <span className="block text-muted">
                    <WebLink href={i.place} />
                  </span>
                </Cell>
                <Cell>{i.interviewer?.name}</Cell>
                <Cell className="min-w-48">
                  {i.recommendation ? <StateBadge of="recommendation" value={i.recommendation} /> : <StateBadge of="interview" value={i.status} />}
                  {i.feedback && <span className="mt-1 block max-w-prose whitespace-pre-line">{i.feedback}</span>}
                </Cell>
                <Cell>
                  {i.status === 'scheduled' && (
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" onClick={() => setDialog({ type: 'cancel', interview: i })}>
                        Cancel
                      </Button>
                      <Button variant="secondary" onClick={() => setDialog({ type: 'result', interview: i })}>
                        Record result
                      </Button>
                    </div>
                  )}
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      {dialog?.type === 'new' && <InterviewModal candidate={candidate} onClose={close} onDone={done} />}
      {dialog?.type === 'result' && <ResultModal interview={dialog.interview} name={candidate.name} onClose={close} onDone={done} />}
      {dialog?.type === 'cancel' && (
        <ConfirmModal
          title="Cancel this interview?"
          confirmLabel="Cancel interview"
          action={action}
          onClose={close}
          onConfirm={async () => {
            if ((await action.run(() => api.patch(`/hr/interviews/${dialog.interview.id}`, { status: 'cancelled' }))).ok) done();
          }}
        >
          The interviewer is told. Tell the candidate yourself.
        </ConfirmModal>
      )}
    </Section>
  );
}

export default function CandidateDetail({ id }) {
  const navigate = useNavigate();
  const record = useResource(`/hr/candidates/${id}`);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const done = () => {
    close();
    record.reload();
  };
  const move = (stage, note) => api.patch(`/hr/candidates/${id}/stage`, { stage, note });
  const choose = async (stage) => {
    if (ENDINGS[stage]) setDialog(stage);
    else if ((await action.run(() => move(stage))).ok) done();
  };
  return (
    <>
      <BackLink to="/app/hr/recruitment?view=candidates">Candidates</BackLink>
      <Resource of={record}>
        {({ candidate: c }) => {
          const hired = c.stage === 'hired';
          const ended = hired || ENDINGS[c.stage];
          const live = c.offers.some((o) => ['draft', 'sent', 'accepted'].includes(o.status));
          return (
            <>
              <PageHeader title={c.name} description={c.job?.title}>
                {!hired && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="ghost" onClick={() => setDialog('delete')}>
                      Delete
                    </Button>
                    <Button variant="secondary" onClick={() => setDialog('edit')}>
                      Edit
                    </Button>
                    <FilterSelect label="Stage" value={c.stage} disabled={action.busy} onChange={choose}>
                      <Options of={MOVABLE} />
                    </FilterSelect>
                    {c.canHire && <Button onClick={() => setDialog('hire')}>Hire</Button>}
                  </div>
                )}
              </PageHeader>
              <div className="mb-4 space-y-2 empty:hidden">
                {!dialog && action.error && <Alert>{action.error.message}</Alert>}
                {hired && (
                  <Alert tone="info">
                    This candidate was hired. <RecordLink to={`/app/hr/employees/${c.employeeId}`}>Open the employee record</RecordLink>
                  </Alert>
                )}
              </div>
              <Panel className="p-5">
                <Details
                  items={[
                    ['Stage', <StateBadge key="s" of="stage" value={c.stage} />],
                    ['Reason', c.stageNote],
                    ['Job', c.job && <RecordLink key="j" to={`/app/hr/jobs/${c.job.id}`}>{c.job.title}</RecordLink>],
                    ['Email', c.email],
                    ['Phone', c.phone],
                    ['Source', c.source],
                    ['Resume', c.resumeUrl && <WebLink key="r" href={c.resumeUrl}>Open resume</WebLink>],
                    ['Added', formatDate(c.createdAt)],
                    ['Notes', c.notes],
                  ]}
                />
              </Panel>
              <Interviews candidate={c} canSchedule={!ended} onChange={record.reload} />
              <Section title="Offers" action={c.stage === 'selected' && !live && <Button onClick={() => setDialog('offer')}>Create offer</Button>}>
                {c.offers.map((o) => (
                  <OfferPanel key={o.id} offer={o} candidate={c} onChange={record.reload} />
                ))}
                {c.offers.length === 0 && (
                  <Panel>
                    <Empty title="No offers yet">{c.stage !== 'selected' && !ended && 'Move the candidate to Selected to make one.'}</Empty>
                  </Panel>
                )}
              </Section>

              {dialog === 'edit' && <CandidateModal candidate={c} onClose={close} onDone={done} />}
              {dialog === 'offer' && <OfferModal candidate={c} onClose={close} onDone={done} />}
              {dialog === 'hire' && <HireModal candidate={c} onClose={close} onDone={done} />}
              {ENDINGS[dialog] && (
                <FormModal title={ENDINGS[dialog]} submitLabel={dialog === 'rejected' ? 'Reject candidate' : 'Save'} onClose={close} onSubmit={({ note }) => move(dialog, note)} onDone={done}>
                  {(errors) => <Field label="Reason (optional)" name="note" hint="Only people who manage recruitment see this. Interviews still ahead are cancelled." error={errors.note} />}
                </FormModal>
              )}
              {dialog === 'delete' && (
                <ConfirmModal
                  title={`Delete ${c.name}?`}
                  confirmLabel="Delete candidate"
                  action={action}
                  onClose={close}
                  onConfirm={async () => {
                    if ((await action.run(() => api.delete(`/hr/candidates/${id}`))).ok) navigate('/app/hr/recruitment?view=candidates', { replace: true });
                  }}
                >
                  Their details, interviews and offers are removed for good. To keep a record, reject them instead.
                </ConfirmModal>
              )}
            </>
          );
        }}
      </Resource>
    </>
  );
}
