import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { BackLink } from '../../components/records.jsx';
import { Button, ConfirmModal, Details, PageHeader, Panel, Resource, Section } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useAction, useResource } from '../../lib/hooks.js';
import { StateBadge } from './recruiting.jsx';
import { CandidateList, CandidateModal, JobModal } from './Recruitment.jsx';
import { EMPLOYMENT_TYPES } from './shared.jsx';

export default function JobDetail({ id }) {
  const navigate = useNavigate();
  const record = useResource(`/hr/jobs/${id}`);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const close = () => {
    setDialog(null);
    action.clear();
  };
  return (
    <>
      <BackLink to="/app/hr/recruitment">Recruitment</BackLink>
      <Resource of={record}>
        {({ job }) => (
          <>
            <PageHeader title={job.title} description={job.location}>
              <div className="flex flex-wrap gap-2">
                {job.candidates === 0 && (
                  <Button variant="ghost" onClick={() => setDialog('delete')}>
                    Delete
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setDialog('edit')}>
                  Edit
                </Button>
              </div>
            </PageHeader>
            <Panel className="p-5">
              <Details
                items={[
                  ['Status', <StateBadge key="s" of="job" value={job.status} />],
                  ['Hired', `${job.hired} of ${job.openings}`],
                  ['Department', job.department?.name],
                  ['Employment', EMPLOYMENT_TYPES[job.employmentType]],
                  ['Description', job.description],
                ]}
              />
            </Panel>
            <Section
              title="Candidates"
              action={
                job.status === 'open' && (
                  <Button onClick={() => setDialog('candidate')}>
                    <Plus aria-hidden className="size-4" />
                    Add candidate
                  </Button>
                )
              }
            >
              <CandidateList jobId={id} />
            </Section>
            {dialog === 'edit' && (
              <JobModal
                job={job}
                onClose={close}
                onDone={() => {
                  close();
                  record.reload();
                }}
              />
            )}
            {dialog === 'candidate' && <CandidateModal jobId={id} onClose={close} onDone={({ candidate }) => navigate(`/app/hr/candidates/${candidate.id}`)} />}
            {dialog === 'delete' && (
              <ConfirmModal
                title={`Delete ${job.title}?`}
                confirmLabel="Delete job"
                action={action}
                onClose={close}
                onConfirm={async () => {
                  if ((await action.run(() => api.delete(`/hr/jobs/${id}`))).ok) navigate('/app/hr/recruitment', { replace: true });
                }}
              >
                Nobody has applied for it. This cannot be undone.
              </ConfirmModal>
            )}
          </>
        )}
      </Resource>
    </>
  );
}
