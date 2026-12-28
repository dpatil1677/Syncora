import { Field, FormModal, Loading } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useResource } from '../lib/hooks.js';

const LABELS = { leads: 'leads', deals: 'open deals', customers: 'customers', activities: 'planned activities', tickets: 'unresolved tickets', projects: 'running projects', tasks: 'unfinished tasks', interviews: 'planned interviews', reports: 'people who report to them' };

/** Gives one member's unfinished work to another, for example when somebody leaves. */
export function Handover({ member, members, onClose, onDone }) {
  const { data, error } = useResource(`/members/${member.id}/work`);
  const held = Object.entries(data?.work ?? {}).filter(([, count]) => count > 0);
  const others = members.filter((m) => m.id !== member.id && m.status === 'active');
  return (
    <FormModal
      title={`Hand over ${member.name}'s work`}
      submitLabel="Hand over"
      disabled={held.length === 0}
      onClose={onClose}
      onSubmit={(values) => api.post(`/members/${member.id}/handover`, values)}
      onDone={() => onDone(`${member.name}'s work was handed over.`)}
    >
      {(errors) => {
        if (error) return <p className="text-sm">{error.message}</p>;
        if (!data) return <Loading />;
        if (!held.length) return <p className="text-sm">{member.name} has no unfinished work.</p>;
        return (
          <>
            <div className="text-sm">
              <p>This moves:</p>
              <ul className="mt-1 list-disc pl-5">
                {held.map(([key, count]) => (
                  <li key={key}>
                    {count} {LABELS[key]}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-muted">Finished work keeps {member.name}&apos;s name. All of it moves, or nothing does.</p>
            </div>
            <Field as="select" label="Give it to" name="toMemberId" defaultValue="" error={errors.toMemberId && 'Choose a person'}>
              <option value="" disabled>
                Choose a person
              </option>
              {others.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.role?.name})
                </option>
              ))}
            </Field>
          </>
        );
      }}
    </FormModal>
  );
}
