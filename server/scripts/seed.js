// Creates two independent demo companies in the local development database.
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { env, isProduction } from '../src/config/env.js';
import { runInTenant } from '../src/core/context.js';
import { connectDatabase, inTransaction } from '../src/core/db.js';
import { calculateTotals, issuerOf } from '../src/core/line-items.js';
import { addDays, instantAt, todayIn } from '../src/core/money.js';
import { hashPassword } from '../src/core/tokens.js';
import {
  Activity, Attendance, AttendanceCorrection, Candidate, Contact, Customer, Deal, Department, Employee, Expense, Holiday, Interview, Invoice, Job, Lead, Leave, LeavePolicy, Membership, Milestone, Organization, Payment, Project, Role, Salary, Task, Ticket, TicketReply, User,
} from '../src/models/index.js';
import { recountLeave } from '../src/modules/hr/calendar.js';
import { weekday } from '../src/modules/hr/days.js';
import { createOrganization } from '../src/modules/organizations/service.js';

if (isProduction || !/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(env.MONGODB_URI)) {
  console.error('Seeding is only allowed on a local development database.');
  process.exit(1);
}

const DEMO_PASSWORD = 'syncora-demo-1';
const companies = [
  { name: 'Aster Digital', domain: 'aster.example', departments: ['Design', 'Engineering', 'Sales'] },
  { name: 'Banyan Consulting', domain: 'banyan.example', departments: ['Advisory', 'Operations'] },
];
const staff = [
  ['HR Manager', 'hr', 'hr_manager'],
  ['Sales Manager', 'sales', 'sales_manager'],
  ['Sales Executive', 'rep', 'sales_executive'],
  ['Project Manager', 'projects', 'project_manager'],
  ['Finance Manager', 'finance', 'finance_manager'],
  ['Employee', 'employee', 'employee'],
];

await connectDatabase();
const passwordHash = await hashPassword(DEMO_PASSWORD);
const account = async (name, email) =>
  (await User.create([{ name, email, passwordHash, emailVerifiedAt: new Date() }]))[0];

for (const { name, domain, departments } of companies) {
  const short = name.split(' ')[0];
  if (await User.exists({ email: `admin@${domain}` })) {
    console.log(`${name} already exists, skipping.`);
    continue;
  }
  await inTransaction(async () => {
    const admin = await account(`${short} Admin`, `admin@${domain}`);
    const organization = await createOrganization({ name, userId: admin._id, status: 'active' });
    await runInTenant(organization._id, async () => {
      const created = await Department.insertMany(departments.map((d) => ({ name: d })));
      for (const [title, prefix, systemKey] of staff) {
        const user = await account(`${short} ${title}`, `${prefix}@${domain}`);
        const role = await Role.findOne({ systemKey });
        await Membership.create([{ userId: user._id, roleId: role._id, departmentId: created[0]._id }]);
      }
    });
  });
  console.log(`Created ${name}: admin@${domain}, ${staff.map(([, p]) => `${p}@${domain}`).join(', ')}`);
}

/** Adds demo accounts that older demo companies do not have yet. */
async function addMissingStaff({ name, domain }) {
  const admin = await User.findOne({ email: `admin@${domain}` });
  const organization = admin && (await Organization.findOne({ name, createdBy: admin._id }));
  if (!organization) return;
  await runInTenant(organization._id, async () => {
    const department = await Department.findOne();
    for (const [title, prefix, systemKey] of staff) {
      const email = `${prefix}@${domain}`;
      if (await User.exists({ email })) continue;
      await inTransaction(async () => {
        const user = await account(`${name.split(' ')[0]} ${title}`, email);
        const role = await Role.findOne({ systemKey });
        await Membership.create([{ userId: user._id, roleId: role._id, departmentId: department?._id ?? null }]);
      });
      console.log(`Added ${email}.`);
    }
  });
}

/** A small sales pipeline, added once per company. */
async function seedSales({ name, domain }) {
  const manager = await User.findOne({ email: `sales@${domain}` });
  const organization = await Organization.findOne({ name, createdBy: (await User.findOne({ email: `admin@${domain}` }))?._id });
  if (!manager || !organization) return;
  await runInTenant(organization._id, async () => {
    if (await Lead.exists({})) return;
    const base = { ownerId: manager._id, currency: organization.settings.currency };
    const inDays = (n) => new Date(Date.now() + n * 86_400_000);
    await inTransaction(async () => {
      const [lead] = await Lead.create([
        { ...base, name: 'Meera Nair', company: 'Lotus Cafe', email: 'meera@lotus.example', source: 'Website', budget: 5_000_000, requirements: 'Website with menu and table booking.', status: 'qualified' },
      ]);
      await Lead.create([{ ...base, name: 'Rohan Shah', company: 'Shah Textiles', email: 'rohan@shah.example', source: 'Referral', budget: 12_000_000 }]);
      const [customer] = await Customer.create([{ ownerId: manager._id, name: 'Harbor Logistics', email: 'accounts@harbor.example', address: 'Ballard Estate, Mumbai' }]);
      await Contact.create([{ customerId: customer._id, name: 'Isha Menon', title: 'Operations lead', email: 'isha@harbor.example' }]);
      await Deal.create([{ ...base, customerId: customer._id, title: 'Shipment tracking portal', amount: 25_000_000, stage: 'proposal', probability: 50, expectedCloseDate: inDays(30).toISOString().slice(0, 10) }]);
      await Deal.create([{ ...base, customerId: customer._id, title: 'Brand refresh', amount: 7_500_000, stage: 'won', probability: 100, closedAt: new Date() }]);
      await Activity.create([{ assigneeId: manager._id, leadId: lead._id, type: 'call', subject: 'Discuss booking requirements', dueAt: inDays(1) }]);
    });
    console.log(`Added sample sales data to ${name}.`);
  });
}

/** Past results for the sales report, and one open ticket. Added once per company. */
async function seedHistory({ name, domain }) {
  const manager = await User.findOne({ email: `sales@${domain}` });
  const admin = await User.findOne({ email: `admin@${domain}` });
  const organization = admin && (await Organization.findOne({ name, createdBy: admin._id }));
  if (!manager || !organization) return;
  await runInTenant(organization._id, async () => {
    const customer = await Customer.findOne({ name: 'Harbor Logistics' });
    if (!customer || (await Ticket.exists({}))) return;
    const rep = (await User.findOne({ email: `rep@${domain}` })) ?? manager;
    const now = new Date();
    // Thousands of rupees, from 11 months ago to last month. Zero stands for a lost deal.
    const amounts = [90, 60, 140, 0, 110, 175, 80, 0, 210, 130, 160];
    await inTransaction(async () => {
      for (const [i, amount] of amounts.entries()) {
        const closedAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - amounts.length + i, 12, 6));
        const outcome = amount
          ? { title: `Project phase ${i + 1}`, stage: 'won', probability: 100, amount: amount * 100_000 }
          : { title: `Proposal ${i + 1}`, stage: 'lost', probability: 0, amount: 9_500_000, lostReason: 'Chose another supplier' };
        const ownerId = (i % 3 ? manager : rep)._id;
        await Deal.create([{ ...outcome, customerId: customer._id, ownerId, currency: 'INR', createdAt: closedAt, closedAt }]);
      }
      const { counters } = await Organization.findOneAndUpdate(
        { _id: organization._id },
        { $inc: { 'counters.ticket': 1 } },
        { returnDocument: 'after' },
      );
      const [ticket] = await Ticket.create([
        {
          number: `T-${String(counters.ticket).padStart(4, '0')}`,
          customerId: customer._id,
          assigneeId: manager._id,
          subject: 'Tracking page shows old status',
          description: 'Shipments delivered yesterday still appear as in transit.',
          priority: 'high',
          status: 'in_progress',
        },
      ]);
      await TicketReply.create([
        { ticketId: ticket._id, authorId: manager._id, kind: 'to_customer', body: 'We found the delayed job and are fixing it today.' },
      ]);
    });
    console.log(`Added past sales and a ticket to ${name}.`);
  });
}

/** One project in progress with a part-paid invoice. Added once per company. */
async function seedDelivery({ name, domain }) {
  const people = {};
  for (const prefix of ['admin', 'projects', 'finance', 'employee']) people[prefix] = await User.findOne({ email: `${prefix}@${domain}` });
  const organization = people.admin && (await Organization.findOne({ name, createdBy: people.admin._id }));
  if (!organization || !people.projects || !people.finance || !people.employee) return;
  await runInTenant(organization._id, async () => {
    const deal = await Deal.findOne({ title: 'Brand refresh', stage: 'won' });
    if (!deal || (await Project.exists({}))) return;
    const day = (n) => addDays(todayIn(organization.settings.timezone), n);
    await inTransaction(async () => {
      const customer = await Customer.findById(deal.customerId);
      const { counters } = await Organization.findOneAndUpdate(
        { _id: organization._id },
        { $inc: { 'counters.project': 1, 'counters.invoice': 1 } },
        { returnDocument: 'after' },
      );
      const numbered = (prefix, n) => `${prefix}-${String(n).padStart(4, '0')}`;
      const { customerId, currency } = deal;
      const [project] = await Project.create([
        {
          number: numbered('P', counters.project), name: deal.title, dealId: deal._id, customerId, managerId: people.projects._id,
          status: 'active', startDate: day(-20), dueDate: day(40), value: deal.amount, currency,
        },
      ]);
      const projectId = project._id;
      const [design] = await Milestone.create([
        { projectId, name: 'Logo and colors approved', dueDate: day(-5), amount: 3_000_000, status: 'approved' },
      ]);
      await Milestone.create([{ projectId, name: 'Brand guide delivered', dueDate: day(35), amount: 3_355_900 }]);
      const task = (title, extra) => Task.create([{ projectId, title, assigneeId: people.employee._id, ...extra }]);
      await task('Prepare logo options', { status: 'done', dueDate: day(-10) });
      await task('Write the brand guide', { status: 'in_progress', dueDate: day(20), priority: 'high' });
      await task('Design business cards', { dueDate: day(-1) });
      const totals = calculateTotals([{ description: design.name, quantity: 1, unitPrice: design.amount, taxRate: 18 }]);
      const paid = 1_500_000;
      const [invoice] = await Invoice.create([
        {
          ...totals, projectId, customerId, currency, milestoneId: design._id, number: numbered('INV', counters.invoice), status: 'issued',
          balance: totals.total - paid, issuedOn: day(-4), dueDate: day(11), issuer: issuerOf(organization),
          recipient: { name: customer.name, email: customer.email, phone: customer.phone, address: customer.address },
        },
      ]);
      await Payment.create([
        {
          invoiceId: invoice._id, requestKey: randomUUID(), amount: paid, currency, receivedOn: day(-1),
          method: 'bank_transfer', reference: 'DEMO-001', recordedById: people.finance._id,
        },
      ]);
    });
    console.log(`Added a project and a part-paid invoice to ${name}.`);
  });
}

/** A few project and general costs, one still waiting for approval. Added once per company. */
async function seedExpenses({ name, domain }) {
  const [admin, manager, finance] = await Promise.all(['admin', 'projects', 'finance'].map((p) => User.findOne({ email: `${p}@${domain}` })));
  const organization = admin && (await Organization.findOne({ name, createdBy: admin._id }));
  if (!organization || !manager || !finance) return;
  await runInTenant(organization._id, async () => {
    const project = await Project.findOne({ name: 'Brand refresh' });
    if (!project || (await Expense.exists({}))) return;
    const day = (n) => addDays(todayIn(organization.settings.timezone), n);
    const { currency } = project;
    const approved = { currency, submittedById: manager._id, status: 'approved', decidedById: finance._id };
    await inTransaction(async () => {
      for (const expense of [
        { ...approved, projectId: project._id, description: 'Freelance illustrator', category: 'contractors', amount: 800_000, spentOn: day(-12) },
        { ...approved, projectId: project._id, description: 'Font license', category: 'software', amount: 240_000, spentOn: day(-9) },
        { ...approved, submittedById: admin._id, description: 'Office internet', category: 'office', amount: 150_000, spentOn: day(-6) },
        { currency, submittedById: manager._id, projectId: project._id, description: 'Sample prints', category: 'other', amount: 65_000, spentOn: day(-2) },
      ]) {
        await Expense.create([expense]);
      }
    });
    console.log(`Added expenses to ${name}.`);
  });
}

/** Employee records for every demo account, two weeks of attendance, and requests to decide. Added once per company. */
async function seedPeople({ name, domain }) {
  const admin = await User.findOne({ email: `admin@${domain}` });
  const organization = admin && (await Organization.findOne({ name, createdBy: admin._id }));
  if (!organization) return;
  await runInTenant(organization._id, async () => {
    if (await Employee.exists({})) return;
    const { timezone, workingDays } = organization.settings;
    const today = todayIn(timezone);
    const works = (date) => workingDays.includes(weekday(date));
    // The nth working day before or after today.
    const workday = (n) => {
      let date = today;
      for (let left = Math.abs(n); left > 0; ) {
        date = addDays(date, Math.sign(n));
        if (works(date)) left -= 1;
      }
      return date;
    };
    const titles = [
      ['admin', 'Managing Director', null], ['hr', 'HR Manager', 'admin'], ['sales', 'Sales Manager', 'admin'], ['rep', 'Sales Executive', 'sales'],
      ['projects', 'Project Manager', 'admin'], ['finance', 'Finance Manager', 'admin'], ['employee', 'Designer', 'projects'],
    ];
    const added = {};
    await inTransaction(async () => {
      for (const [prefix, designation, manager] of titles) {
        const user = await User.findOne({ email: `${prefix}@${domain}` });
        const member = user && (await Membership.findOne({ userId: user._id }));
        if (!member) continue;
        const { counters } = await Organization.findOneAndUpdate({ _id: organization._id }, { $inc: { 'counters.employee': 1 } }, { returnDocument: 'after' });
        [added[prefix]] = await Employee.create([
          {
            code: `E-${String(counters.employee).padStart(4, '0')}`, userId: user._id, email: user.email, name: user.name, designation,
            departmentId: member.departmentId, managerId: added[manager]?._id ?? null, joinedOn: addDays(today, -400),
          },
        ]);
      }
      const { employee, rep } = added;
      if (!employee || !rep) return;
      for (const { _id: employeeId } of Object.values(added)) {
        for (let n = -10; n < 0; n += 1) {
          // One forgotten day, which the employee asks to correct below.
          if (employeeId === employee._id && n === -2) continue;
          const date = workday(n);
          const minute = String((n + 20) % 40).padStart(2, '0');
          await Attendance.create([{ employeeId, date, checkIn: instantAt(date, `09:${minute}`, timezone), checkOut: instantAt(date, `18:${minute}`, timezone) }]);
        }
      }
      const missed = workday(-2);
      await AttendanceCorrection.create([
        { employeeId: employee._id, date: missed, checkIn: instantAt(missed, '09:30', timezone), checkOut: instantAt(missed, '18:15', timezone), reason: 'Was at a client office all day' },
      ]);
      await Leave.create([{ employeeId: employee._id, type: 'annual', from: workday(8), to: workday(9), days: 2, reason: 'Family function' }]);
      await Leave.create([{ employeeId: rep._id, type: 'casual', from: workday(4), to: workday(4), days: 1, reason: 'Personal work', status: 'approved', decidedById: added.sales?.userId ?? admin._id }]);
    });
    console.log(`Added employees, attendance and leave to ${name}.`);
  });
}

/** Monthly salaries, so payroll can be started. Added once per company. Amounts are in thousands of rupees. */
async function seedSalaries({ name, domain }) {
  const admin = await User.findOne({ email: `admin@${domain}` });
  const organization = admin && (await Organization.findOne({ name, createdBy: admin._id }));
  if (!organization) return;
  await runInTenant(organization._id, async () => {
    if (await Salary.exists({})) return;
    // The administrator has none, to show how payroll reports it.
    const basic = { hr: 48, sales: 55, rep: 32, projects: 60, finance: 58, employee: 35 };
    await inTransaction(async () => {
      for (const [prefix, thousands] of Object.entries(basic)) {
        const employee = await Employee.findOne({ email: `${prefix}@${domain}` });
        if (!employee) continue;
        const amount = thousands * 100_000;
        await Salary.create([
          {
            employeeId: employee._id, from: employee.joinedOn.slice(0, 7), currency: organization.settings.currency,
            earnings: [{ name: 'Basic', amount }, { name: 'House rent allowance', amount: amount * 0.4 }],
            deductions: [{ name: 'Provident fund', amount: 180_000 }, { name: 'Professional tax', amount: 20_000 }],
          },
        ]);
      }
    });
    console.log(`Added salaries to ${name}.`);
  });
}

/** Yearly allowances and the coming year's holidays. Added once per company. */
async function seedLeaveRules({ name, domain }) {
  const admin = await User.findOne({ email: `admin@${domain}` });
  const organization = admin && (await Organization.findOne({ name, createdBy: admin._id }));
  if (!organization) return;
  await runInTenant(organization._id, async () => {
    if (await LeavePolicy.exists({})) return;
    const today = todayIn(organization.settings.timezone);
    const fixed = [['01-01', 'New Year’s Day'], ['01-26', 'Republic Day'], ['05-01', 'Labour Day'], ['08-15', 'Independence Day'], ['10-02', 'Gandhi Jayanti'], ['12-25', 'Christmas Day']];
    const year = Number(today.slice(0, 4));
    // Only later dates, because the past days already have attendance.
    const coming = [year, year + 1].flatMap((y) => fixed.map(([day, holiday]) => ({ date: `${y}-${day}`, name: holiday }))).filter((h) => h.date > today);
    await inTransaction(async () => {
      await LeavePolicy.create([{ annual: 18, sick: 10, casual: 7 }]);
      for (const holiday of coming) {
        if (await Holiday.exists({ date: holiday.date })) continue;
        await Holiday.create([holiday]);
        await recountLeave(organization.settings, holiday.date);
      }
    });
    console.log(`Added leave allowances and holidays to ${name}.`);
  });
}

/** Two jobs with candidates at different stages. Added once per company. */
async function seedRecruitment({ name, domain }) {
  const admin = await User.findOne({ email: `admin@${domain}` });
  const organization = admin && (await Organization.findOne({ name, createdBy: admin._id }));
  if (!organization) return;
  await runInTenant(organization._id, async () => {
    if (await Job.exists({})) return;
    const { timezone } = organization.settings;
    const hr = await User.findOne({ email: `hr@${domain}` });
    const lead = await User.findOne({ email: `projects@${domain}` });
    await inTransaction(async () => {
      const [designer] = await Job.create([{ title: 'UI Designer', location: 'Pune', openings: 2, description: 'Designs web and mobile screens with the project team.' }]);
      await Job.create([{ title: 'Accounts Intern', location: 'Mumbai', openings: 1, employmentType: 'intern' }]);
      const people = [
        ['Isha Kulkarni', 'applied', 'Job board'], ['Farhan Shaikh', 'interview', 'Referral'],
        ['Meera Nair', 'selected', 'Job board'], ['Rohan Das', 'rejected', 'Website'],
      ];
      for (const [person, stage, source] of people) {
        const [candidate] = await Candidate.create([
          { jobId: designer._id, name: person, email: `${person.split(' ')[0].toLowerCase()}@candidates.example`, source, stage, stageNote: stage === 'rejected' ? 'Looking for a remote role' : '' },
        ]);
        if (stage !== 'interview' || !hr || !lead) continue;
        const at = instantAt(addDays(todayIn(timezone), 2), '11:00', timezone);
        await Interview.create([{ candidateId: candidate._id, at, place: 'Meeting room 1', interviewerId: lead._id, scheduledById: hr._id }]);
      }
    });
    console.log(`Added jobs and candidates to ${name}.`);
  });
}

for (const company of companies) {
  await addMissingStaff(company);
  await seedSales(company);
  await seedHistory(company);
  await seedDelivery(company);
  await seedExpenses(company);
  await seedPeople(company);
  await seedSalaries(company);
  await seedLeaveRules(company);
  await seedRecruitment(company);
}
console.log(`Password for every demo account: ${DEMO_PASSWORD}`);
await mongoose.disconnect();
