import { env } from '../src/config/env.js';
import { outbox } from '../src/core/mailer.js';
import { addDays } from '../src/core/money.js';
import { Enquiry, User } from '../src/models/index.js';
import { connect, disconnect, post, registerCompany, uniqueEmail } from './helpers.js';

beforeAll(connect);
afterAll(disconnect);
afterEach(() => {
  env.SALES_EMAIL = '';
});

const day = (n) => addDays(new Date().toISOString().slice(0, 10), n);
const contact = (more) => ({ kind: 'contact', name: 'Vera Visitor', email: uniqueEmail('visitor'), company: 'Visitor Ltd', message: 'Do you import spreadsheets?', ...more });
const demo = (more) => ({ kind: 'demo', name: 'Dev Demo', email: uniqueEmail('demo'), company: 'Demo Ltd', teamSize: '11-50', interests: ['sales'], preferredDate: day(3), preferredTime: 'morning', timezone: 'Asia/Kolkata', ...more });

test('anyone can send a message or ask for a demo', async () => {
  const [message, request] = [contact(), demo()];
  await post('/enquiries', message).expect(201);
  const res = await post('/enquiries', request).expect(201);
  expect(res.body).toEqual({ message: 'Your request has arrived.' }); // nothing about the stored record
  expect(await Enquiry.findOne({ email: message.email })).toMatchObject({ kind: 'contact', status: 'new', message: message.message });
  expect(await Enquiry.findOne({ email: request.email })).toMatchObject({ preferredDate: day(3), preferredTime: 'morning', timezone: 'Asia/Kolkata' });
});

test('problems are named field by field', async () => {
  const wrong = async (body) => (await post('/enquiries', body).expect(400)).body.error.details.map((d) => d.field).sort();
  expect(await wrong(contact({ name: ' ', email: 'nope', message: '' }))).toEqual(['email', 'message', 'name']);
  expect(await wrong(demo({ teamSize: '', preferredDate: day(-5), preferredTime: '', timezone: 'Mars/Base' }))).toEqual(['preferredDate', 'preferredTime', 'teamSize', 'timezone']);
  expect(await wrong(demo({ preferredDate: day(200), interests: ['yachts'] }))).toEqual(['interests.0', 'preferredDate']);
  await post('/enquiries', contact({ kind: 'other' })).expect(400);
  await post('/enquiries', contact({ message: 'x'.repeat(2001) })).expect(400);
});

test('a visitor cannot set the status, and robots are ignored without being told', async () => {
  const sneaky = contact({ status: 'closed' });
  await post('/enquiries', sneaky).expect(201);
  expect((await Enquiry.findOne({ email: sneaky.email })).status).toBe('new');
  const robot = contact({ website: 'https://spam.example' });
  await post('/enquiries', robot).expect(201);
  expect(await Enquiry.countDocuments({ email: robot.email })).toBe(0);
});

test('the sales inbox is told when it is set, and replies go to the visitor', async () => {
  const before = outbox.length;
  await post('/enquiries', contact()).expect(201);
  expect(outbox).toHaveLength(before);
  env.SALES_EMAIL = 'sales@vendor.example';
  const request = demo({ company: 'Line\r\nBcc: x@evil.example', message: '<b>Hi</b>' });
  await post('/enquiries', request).expect(201);
  const mail = outbox.at(-1);
  expect(mail).toMatchObject({ to: 'sales@vendor.example', replyTo: request.email });
  expect(mail.subject).not.toMatch(/[\r\n]/);
  expect(mail.html).not.toContain('<b>');
  expect(mail.text).toContain(`${day(3)}, morning (Asia/Kolkata)`);
});

test('only platform administrators can read, update and remove requests', async () => {
  const owner = await registerCompany('Enquiry Co');
  const request = demo();
  await post('/enquiries', request).expect(201);
  const { id } = await Enquiry.findOne({ email: request.email });
  await owner.get('/platform/enquiries').expect(403);
  await owner.patch(`/platform/enquiries/${id}`, { status: 'closed' }).expect(403);
  await owner.delete(`/platform/enquiries/${id}`).expect(403);

  await User.updateOne({ _id: owner.user.id }, { isSuperAdmin: true });
  const { body } = await owner.get('/platform/enquiries?status=new').expect(200);
  expect(body.items.find((e) => e.id === id)).toMatchObject({ email: request.email, kind: 'demo', interests: ['sales'] });
  await owner.patch(`/platform/enquiries/${id}`, { status: 'contacted' }).expect(200);
  expect((await owner.get('/platform/enquiries?status=new')).body.items.some((e) => e.id === id)).toBe(false);
  await owner.patch(`/platform/enquiries/${id}`, { status: 'lost' }).expect(400);
  await owner.delete(`/platform/enquiries/${id}`).expect(204);
  await owner.delete(`/platform/enquiries/${id}`).expect(404);
});
