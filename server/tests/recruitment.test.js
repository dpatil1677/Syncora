import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { addDays, todayIn } from '../src/core/money.js';
import { addMember, clientFor, connect, disconnect, lastMail, PASSWORD, post, registerCompany, roleId, uniqueEmail } from './helpers.js';

const today = todayIn('Asia/Kolkata');
const code = (res) => res.body.error?.code;
const fields = (res) => res.body.error?.details?.map((d) => d.field);
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};

let admin;
let hr;
let lead;
let worker;
let outsider;
const newJob = async (extra) => (await ok(hr.post('/hr/jobs', { title: 'Designer', openings: 1, ...extra }), 201)).job;
const apply = async (jobId, extra) => (await ok(hr.post('/hr/candidates', { jobId, name: 'Cara Candidate', email: uniqueEmail('cand'), ...extra }), 201)).candidate;
const move = (id, stage, note) => hr.patch(`/hr/candidates/${id}/stage`, { stage, note });
const read = async (id) => (await ok(hr.get(`/hr/candidates/${id}`))).candidate;
const terms = (extra) => ({
  designation: 'Senior Designer', departmentId: null, employmentType: 'full_time', joinsOn: addDays(today, 30), replyBy: addDays(today, 7),
  earnings: [{ name: 'Basic', amount: 5_000_000 }, { name: 'Allowance', amount: 1_000_000 }], terms: 'Three months of probation.', ...extra,
});
const offerTo = (candidateId, extra) => hr.post('/hr/offers', { candidateId, ...terms(extra) });
const answer = (id, status, note) => hr.post(`/hr/offers/${id}/decision`, { status, note });
/** A candidate with an accepted offer. */
const ready = async (jobId, extra) => {
  const candidate = await apply(jobId, extra);
  await ok(move(candidate.id, 'selected'));
  const { offer } = await ok(offerTo(candidate.id), 201);
  await ok(hr.post(`/hr/offers/${offer.id}/send`, {}));
  await ok(answer(offer.id, 'accepted'));
  return { ...candidate, offer };
};

beforeAll(async () => {
  await connect();
  admin = await registerCompany('Hiring Co');
  hr = await addMember(admin, 'hr_manager');
  lead = await addMember(admin, 'project_manager');
  worker = await addMember(admin, 'employee');
  outsider = await registerCompany('Other Hiring Co');
});
afterAll(disconnect);

describe('jobs and candidates', () => {
  test('a job counts its candidates, and only an open one takes them', async () => {
    const job = await newJob({ openings: 2 });
    await apply(job.id);
    const email = uniqueEmail('twice');
    await apply(job.id, { email });
    expect(fields(await hr.post('/hr/candidates', { jobId: job.id, name: 'Again', email: email.toUpperCase() }))).toEqual(['email']);
    expect((await ok(hr.get(`/hr/jobs/${job.id}`))).job).toMatchObject({ candidates: 2, active: 2, hired: 0 });
    expect(code(await hr.delete(`/hr/jobs/${job.id}`))).toBe('JOB_HAS_CANDIDATES');
    await ok(hr.put(`/hr/jobs/${job.id}`, { title: 'Designer', openings: 2, status: 'on_hold' }));
    expect(code(await hr.post('/hr/candidates', { jobId: job.id, name: 'Late', email: uniqueEmail('late') }))).toBe('JOB_NOT_OPEN');
    expect(fields(await hr.post('/hr/jobs', { title: '', openings: 0 }))).toEqual(['title', 'openings']);
    expect(fields(await hr.post('/hr/candidates', { jobId: job.id, name: '', email: 'x', resumeUrl: 'javascript:alert(1)' }))).toEqual(['name', 'email', 'resumeUrl']);
  });

  test('rejecting someone keeps the reason and calls off their interview', async () => {
    const { id } = await apply((await newJob()).id);
    await ok(hr.post(`/hr/candidates/${id}/interviews`, { date: addDays(today, 3), time: '11:00', interviewerId: lead.user.id }), 201);
    await ok(move(id, 'rejected', 'Not enough experience'));
    expect(await read(id)).toMatchObject({ stage: 'rejected', stageNote: 'Not enough experience', interviews: [{ status: 'cancelled' }] });
    expect((await ok(lead.get('/notifications'))).items[0].message).toBe('The interview with Cara Candidate was cancelled.');
    expect(code(await hr.post(`/hr/candidates/${id}/interviews`, { date: today, time: '11:00', interviewerId: lead.user.id }))).toBe('CANDIDATE_CLOSED');
    expect(fields(await move(id, 'hired'))).toEqual(['stage']);
    await hr.delete(`/hr/candidates/${id}`).expect(204);
    await hr.get(`/hr/candidates/${id}`).expect(404);
  });
});

test('an interviewer sees and reports only their own interviews', async () => {
  const { id } = await apply((await newJob()).id, { phone: '+91 98765 43210', notes: 'Asks for a lot' });
  const schedule = (extra) => hr.post(`/hr/candidates/${id}/interviews`, { date: '2030-01-07', time: '14:30', place: 'Room 2', interviewerId: lead.user.id, ...extra });
  expect(fields(await schedule({ interviewerId: outsider.user.id }))).toEqual(['interviewerId']);
  expect(fields(await schedule({ time: '25:00' }))).toEqual(['time']);
  const { candidate } = await ok(schedule(), 201);
  // 14:30 in India is 09:00 UTC.
  expect(candidate).toMatchObject({ stage: 'interview', interviews: [{ at: '2030-01-07T09:00:00.000Z', status: 'scheduled' }] });
  const { items } = await ok(lead.get('/hr/interviews'));
  expect(items).toMatchObject([{ candidate: { name: 'Cara Candidate' }, job: 'Designer', place: 'Room 2' }]);
  expect(JSON.stringify(items)).not.toMatch(/98765|Asks for/);
  expect((await ok(worker.get('/hr/interviews'))).items).toEqual([]);

  const report = (who, body) => who.patch(`/hr/interviews/${items[0].id}`, body);
  const good = { status: 'completed', recommendation: 'yes', feedback: 'Strong portfolio' };
  await report(worker, good).expect(404);
  await report(outsider, good).expect(404);
  expect(code(await report(lead, { status: 'cancelled' }))).toBe('ASK_RECRUITER');
  expect(fields(await report(lead, { status: 'completed', feedback: '' }))).toEqual(['recommendation', 'feedback']);
  await ok(report(lead, good));
  expect(code(await report(lead, good))).toBe('INTERVIEW_CLOSED');
  expect((await read(id)).interviews[0]).toMatchObject({ recommendation: 'yes', feedback: 'Strong portfolio', interviewer: { id: lead.user.id } });
  expect((await ok(hr.get('/notifications'))).items[0].message).toBe('The interview with Cara Candidate has a result.');
});

describe('offers', () => {
  test('need a selected candidate, and one is open at a time', async () => {
    const { id } = await apply((await newJob()).id);
    expect(code(await offerTo(id))).toBe('NOT_SELECTED');
    await ok(move(id, 'selected'));
    expect(fields(await offerTo(id, { replyBy: addDays(today, -1) }))).toEqual(['replyBy']);
    expect(fields(await offerTo(id, { joinsOn: today }))).toEqual(['joinsOn']);
    expect(fields(await offerTo(id, { earnings: [] }))).toEqual(['earnings']);
    const results = await Promise.all([offerTo(id), offerTo(id)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(code(await move(id, 'rejected'))).toBe('OFFER_OPEN');
  });

  test('a sent letter is emailed as a PDF and never changes', async () => {
    const email = uniqueEmail('offer');
    const { id } = await apply((await newJob()).id, { email });
    await ok(move(id, 'selected'));
    const { offer } = await ok(offerTo(id), 201);
    expect(offer).toMatchObject({ number: expect.stringMatching(/^O-\d{4}$/), status: 'draft' });
    expect(code(await answer(offer.id, 'accepted'))).toBe('OFFER_NOT_OPEN');
    const sent = await ok(hr.post(`/hr/offers/${offer.id}/send`, { email }));
    expect(sent).toMatchObject({ emailed: true, offer: { status: 'sent', issuedOn: today } });
    const mail = lastMail(email);
    expect(mail.subject).toBe(`Offer letter ${offer.number} from Hiring Co`);
    expect(mail.text).not.toMatch(/60,?000/);
    expect(mail.attachments[0].content.subarray(0, 5).toString()).toBe('%PDF-');
    expect(code(await hr.put(`/hr/offers/${offer.id}`, terms()))).toBe('OFFER_LOCKED');
    expect(code(await hr.delete(`/hr/offers/${offer.id}`))).toBe('OFFER_LOCKED');
    expect(code(await hr.delete(`/hr/candidates/${id}`))).toBe('OFFER_OPEN');

    const pdf = await hr.get(`/hr/offers/${offer.id}/pdf`).expect(200);
    expect(pdf.headers['content-disposition']).toContain(`Offer-${offer.number}.pdf`);
    // Declined, then a better one.
    await ok(answer(offer.id, 'declined', 'Pay too low'));
    await ok(offerTo(id), 201);
    expect((await read(id)).offers.map((o) => o.status)).toEqual(['draft', 'declined']);
    expect(JSON.stringify(await ok(admin.get('/audit-logs')))).not.toContain('5000000');
  });
});

describe('hiring', () => {
  test('creates the employee, invitation and salary together, once, and closes the job', async () => {
    const { department } = await ok(hr.post('/departments', { name: 'Studio' }), 201);
    const job = await newJob({ departmentId: department.id });
    const email = uniqueEmail('hire');
    const { id, offer } = await ready(job.id, { email });
    const before = (await ok(hr.get('/dashboard'))).people.vacancies;
    const hire = async (extra) => hr.post(`/hr/candidates/${id}/hire`, { email, joinedOn: offer.joinsOn, roleId: await roleId(admin, 'employee'), ...extra });
    expect(fields(await hire({ roleId: undefined }))).toEqual(['roleId']);
    const results = await Promise.all([hire(), hire()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const { employeeId } = results.find((r) => r.status === 201).body;

    expect((await ok(hr.get(`/hr/employees/${employeeId}`))).employee).toMatchObject({ name: 'Cara Candidate', designation: 'Senior Designer', account: 'invited', joinedOn: offer.joinsOn });
    expect((await ok(hr.get(`/hr/salaries/${employeeId}`))).items).toMatchObject([{ from: offer.joinsOn.slice(0, 7), earnings: [{ amount: 5_000_000 }, { amount: 1_000_000 }] }]);
    expect((await ok(hr.get(`/hr/jobs/${job.id}`))).job).toMatchObject({ hired: 1, status: 'closed' });
    expect((await ok(hr.get('/dashboard'))).people.vacancies).toBe(before - 1);
    expect(code(await move(id, 'rejected'))).toBe('ALREADY_HIRED');
    expect(code(await answer(offer.id, 'withdrawn', 'x'))).toBe('ALREADY_HIRED');
    expect(code(await hr.delete(`/hr/candidates/${id}`))).toBe('ALREADY_HIRED');

    const joined = clientFor(await post('/invitations/accept', { token: lastMail(email).token, name: 'Cara', password: PASSWORD }));
    expect((await ok(joined.get('/hr/me'))).employee.id).toBe(employeeId);
  });

  test('a mistaken hire can be undone and repeated', async () => {
    const { id, email, offer } = await ready((await newJob()).id);
    const body = { email, joinedOn: offer.joinsOn, roleId: await roleId(admin, 'employee'), setSalary: false };
    const { employeeId } = await ok(hr.post(`/hr/candidates/${id}/hire`, body), 201);
    expect((await ok(hr.get(`/hr/salaries/${employeeId}`))).items).toEqual([]);
    await hr.delete(`/hr/employees/${employeeId}`).expect(204);
    expect(await read(id)).toMatchObject({ stage: 'selected', employeeId: null, canHire: true });
    await ok(hr.post(`/hr/candidates/${id}/hire`, body), 201);
  });

  test('needs an accepted offer', async () => {
    const { id, email } = await apply((await newJob()).id);
    await ok(move(id, 'selected'));
    const hire = async () => hr.post(`/hr/candidates/${id}/hire`, { email, joinedOn: today, roleId: await roleId(admin, 'employee') });
    expect(code(await hire())).toBe('NO_ACCEPTED_OFFER');
    const { offer } = await ok(offerTo(id), 201);
    await ok(hr.post(`/hr/offers/${offer.id}/send`, {}));
    expect(code(await hire())).toBe('NO_ACCEPTED_OFFER');
    await ok(answer(offer.id, 'withdrawn', 'Position cancelled'));
    expect(code(await hire())).toBe('NO_ACCEPTED_OFFER');
  });
});

test('recruitment is closed to other roles and other companies', async () => {
  const { id, jobId, offer } = await ready((await newJob()).id).then((c) => ({ ...c, jobId: c.job.id }));
  for (const who of [worker, lead]) {
    for (const path of ['/hr/jobs', '/hr/candidates', `/hr/candidates/${id}`, `/hr/offers/${offer.id}/pdf`]) await who.get(path).expect(403);
    await who.post(`/hr/candidates/${id}/hire`, { email: 'x@example.com', joinedOn: today }).expect(403);
  }
  for (const res of await Promise.all([
    outsider.get(`/hr/jobs/${jobId}`),
    outsider.delete(`/hr/jobs/${jobId}`),
    outsider.get(`/hr/candidates/${id}`),
    outsider.patch(`/hr/candidates/${id}/stage`, { stage: 'rejected' }),
    outsider.post('/hr/candidates', { jobId, name: 'X', email: 'x@example.com' }),
    outsider.post(`/hr/candidates/${id}/hire`, { email: 'x@example.com', joinedOn: today }),
    outsider.get(`/hr/offers/${offer.id}/pdf`),
    outsider.post(`/hr/offers/${offer.id}/send`, {}),
    outsider.post(`/hr/offers/${offer.id}/decision`, { status: 'accepted' }),
  ])) {
    expect(res.status).toBe(404);
  }
  expect((await ok(outsider.get('/hr/candidates'))).total).toBe(0);
  expect((await ok(worker.get('/dashboard'))).people).toEqual({});
});
