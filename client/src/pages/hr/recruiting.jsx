import { Badge } from '../../components/ui.jsx';

export const JOB_STATUSES = { open: 'Open', on_hold: 'On hold', closed: 'Closed' };
export const STAGES = { applied: 'Applied', screening: 'Screening', interview: 'Interview', selected: 'Selected', hired: 'Hired', rejected: 'Rejected', withdrawn: 'Withdrew' };
export const INTERVIEW_STATUSES = { scheduled: 'Scheduled', completed: 'Completed', no_show: 'Did not come', cancelled: 'Cancelled' };
export const RECOMMENDATIONS = { yes: 'Hire', unsure: 'Unsure', no: 'Do not hire' };
export const OFFER_STATUSES = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn' };

const LABELS = { job: JOB_STATUSES, stage: STAGES, interview: INTERVIEW_STATUSES, offer: OFFER_STATUSES, recommendation: RECOMMENDATIONS };
const TONES = { open: 'good', selected: 'good', hired: 'good', accepted: 'good', yes: 'good', rejected: 'bad', withdrawn: 'bad', declined: 'bad', no_show: 'bad', no: 'bad' };
export const StateBadge = ({ of, value }) => <Badge tone={TONES[value]}>{LABELS[of][value]}</Badge>;

/** Only addresses that open a web page become links. */
export const WebLink = ({ href, children }) =>
  /^https:\/\//.test(href) ? (
    <a href={href} target="_blank" rel="noreferrer" className="font-medium break-words text-accent hover:underline">
      {children ?? href}
    </a>
  ) : (
    href
  );
