import { useState } from 'react';
import { Options } from '../../components/records.jsx';
import { Button, Cell, Field, FormModal, Panel, Section, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, useResource } from '../../lib/hooks.js';
import { useSession } from '../../lib/store.js';
import { RECOMMENDATIONS, WebLink } from './recruiting.jsx';

/** Records what came of an interview. */
export function ResultModal({ interview, name, onClose, onDone }) {
  const [status, setStatus] = useState('completed');
  return (
    <FormModal
      title={`Interview with ${name}`}
      submitLabel="Save result"
      onClose={onClose}
      onSubmit={({ recommendation, feedback }) => api.patch(`/hr/interviews/${interview.id}`, status === 'completed' ? { status, recommendation, feedback } : { status })}
      onDone={onDone}
    >
      {(errors) => (
        <>
          <Field as="select" label="What happened" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="completed">The interview took place</option>
            <option value="no_show">The candidate did not come</option>
          </Field>
          {status === 'completed' && (
            <>
              <Field as="select" label="Your recommendation" name="recommendation" defaultValue="" error={errors.recommendation}>
                <option value="">Choose one</option>
                <Options of={RECOMMENDATIONS} />
              </Field>
              <Field as="textarea" rows={4} label="Feedback" name="feedback" hint="People who manage recruitment see this." error={errors.feedback} />
            </>
          )}
        </>
      )}
    </FormModal>
  );
}

/** Interviews the signed-in person still has to hold or report on. Shows nothing when there are none. */
export default function MyInterviews() {
  const { timezone } = useSession().organization.settings;
  const interviews = useResource('/hr/interviews');
  const [open, setOpen] = useState(null);
  const items = interviews.data?.items ?? [];
  if (!items.length) return null;
  return (
    <Section title="Your interviews">
      <Panel>
        <Table columns={['When', 'Candidate', 'Where', 'Actions']}>
          {items.map((i) => (
            <tr key={i.id}>
              <Cell className="whitespace-nowrap">{formatDate(i.at, timezone, true)}</Cell>
              <Cell className="min-w-40">
                <span className="font-medium">{i.candidate.name}</span>
                <span className="block text-muted">{i.job}</span>
                {i.candidate.resumeUrl && <WebLink href={i.candidate.resumeUrl}>Resume</WebLink>}
              </Cell>
              <Cell>
                <WebLink href={i.place} />
              </Cell>
              <Cell className="text-right">
                <Button variant="secondary" aria-label={`Record result for ${i.candidate.name}`} onClick={() => setOpen(i)}>
                  Record result
                </Button>
              </Cell>
            </tr>
          ))}
        </Table>
      </Panel>
      {open && (
        <ResultModal
          interview={open}
          name={open.candidate.name}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            interviews.reload();
          }}
        />
      )}
    </Section>
  );
}
