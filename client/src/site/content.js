import { CalendarDays, FolderKanban, Handshake, Receipt, UserRoundSearch, Wallet } from 'lucide-react';
import { brand } from '../brand.js';

/* The words on the public site. Describe only what the app does today. */

export const features = [
  {
    slug: 'sales',
    name: 'Sales and customers',
    icon: Handshake,
    shot: 'deals',
    alt: 'Deals arranged by stage, with the value of each',
    short: 'Leads, a deal pipeline, quotations and support tickets.',
    intro: 'Follow every inquiry from the first message to a signed quotation, and keep looking after the customer afterwards.',
    groups: [
      ['Leads that do not get lost', ['Add leads by hand or import a CSV file', 'See possible duplicates before an import is saved', 'Turn a good lead into a customer and a deal in one step']],
      ['A pipeline you can trust', ['See every deal by stage, owner and value', 'Plan calls and meetings, with reminders', 'Record why a deal was lost, and learn from it']],
      ['Quotations in minutes', ['Build a quotation from line items and tax', 'Send it as a PDF from the same page', 'Revise a sent quotation and keep the earlier version']],
      ['Support after the sale', ['Keep each customer’s questions as tickets', 'Assign them, set a priority and track the replies', 'See open tickets beside the customer’s history']],
    ],
  },
  {
    slug: 'projects',
    name: 'Projects and tasks',
    icon: FolderKanban,
    shot: 'project',
    alt: 'A project with its milestones, tasks and money in one view',
    short: 'Milestones, tasks and the money behind each project.',
    intro: 'A won deal becomes a project with its customer and agreed value already filled in, so work starts without retyping.',
    groups: [
      ['Plan', ['Break work into milestones and tasks', 'Give each task an owner, a priority and a due date', 'See overdue work at a glance']],
      ['Deliver', ['Everyone gets a list of their own tasks', 'Update a task’s status as the work moves on', 'Hand over a colleague’s open work when they leave']],
      ['Know where you stand', ['Compare the agreed value, invoices, payments and costs', 'Open every invoice from the project it belongs to', 'Give project managers only the projects they run']],
    ],
  },
  {
    slug: 'finance',
    name: 'Invoices and expenses',
    icon: Receipt,
    shot: 'finance',
    alt: 'The financial report, with income, costs and unpaid invoices',
    short: 'Invoices, part payments, expenses and financial reports.',
    intro: 'Bill for finished work, see who still owes you, and approve spending before it reaches the accounts.',
    groups: [
      ['Get paid', ['Create an invoice from a project and email the PDF', 'Record part payments until nothing is left to pay', 'Reverse a mistake without deleting its history']],
      ['Control spending', ['Staff submit expenses, and someone else approves them', 'Link a cost to the project that caused it', 'Keep the reason for every refusal']],
      ['Report', ['See income, costs and unpaid invoices for any period', 'Export lists as CSV for your accountant']],
    ],
    note: 'Each invoice belongs to a project. Recurring invoices are not available.',
  },
  {
    slug: 'people',
    name: 'People, attendance and leave',
    icon: CalendarDays,
    shot: 'leave',
    alt: 'A leave request waiting for a decision',
    short: 'Employee records, attendance, leave and holidays.',
    intro: 'Give employees one place to clock in, ask for leave and find their own records, and give HR the full picture.',
    groups: [
      ['Employee records', ['Keep job, contact and manager details together', 'Let employees see their own profile', 'Limit sensitive fields to the roles that need them']],
      ['Attendance', ['Clock in and out from a browser', 'Ask for a correction when something was missed', 'Follow the working days your company sets']],
      ['Leave', ['Set a yearly allowance for each type of leave', 'Approve requests with the remaining days in view', 'Add company holidays, which are not counted as leave']],
      ['Planning', ['See who is away before you promise a date']],
    ],
  },
  {
    slug: 'payroll',
    name: 'Payroll',
    icon: Wallet,
    shot: 'payroll',
    alt: 'A monthly payroll with the pay of each person',
    short: 'Salaries, monthly payroll with approval, and salary slips.',
    intro: 'Prepare one payroll a month from salaries, joining dates and unpaid leave, then have finance approve it.',
    groups: [
      ['Prepare', ['Set up each salary with its allowances and deductions', 'Approved unpaid leave is worked into the pay', 'See days without attendance before you send it for approval']],
      ['Approve', ['The person who prepared a payroll does not approve it when someone else can', 'An approved payroll stays as it was, for your records']],
      ['Share', ['Employees open and download their own PDF slips', 'Nobody sees another person’s pay without permission']],
    ],
    note: `${brand.name} does not calculate income tax or statutory contributions, and does not transfer money. Check those with your accountant.`,
  },
  {
    slug: 'recruitment',
    name: 'Recruitment',
    icon: UserRoundSearch,
    shot: 'recruitment',
    alt: 'Open jobs with the number of candidates in each',
    short: 'Jobs, candidates, interviews and offer letters.',
    intro: 'Take a candidate from application to first day without copying details between files.',
    groups: [
      ['Organize', ['Open a job with the number of places to fill', 'Move candidates through clear stages', 'Keep notes and links beside each person']],
      ['Decide', ['Plan interviews and collect feedback', 'See each interviewer’s recommendation before you decide']],
      ['Hire', ['Write an offer letter and send it as a PDF', 'Turn an accepted candidate into an employee record']],
    ],
  },
];

export const control = [
  ['Roles that fit your company', 'Start with seven ready-made roles, or make your own from 25 permissions.'],
  ['Separate companies', 'Each company works in its own workspace, and every request is checked against it.'],
  ['A record of changes', 'The audit log shows who changed what, and entries cannot be edited.'],
  ['Two-step verification', 'Turn it on for yourself, or require it for the whole company.'],
  ['Search across modules', 'Find a customer, project or invoice from any page. You see only what your role allows.'],
  ['Your data, when you need it', 'People with permission can export lists as CSV files.'],
];

export const benefits = [
  ['Type it once', 'A lead becomes a customer, a deal, a project and an invoice. Names, prices and contacts travel along.'],
  ['Fewer tools to pay for and check', 'Sales, projects, billing and HR share one sign-in, one customer list and one set of permissions.'],
  ['See problems sooner', 'Overdue tasks, unpaid invoices and waiting approvals show up on the dashboard, not at the end of the month.'],
  ['Decisions with a name on them', 'Expenses, leave and payroll need approval, and the reason stays with the record.'],
  ['Employees help themselves', 'People clock in, request leave and download salary slips without writing to HR.'],
  ['The right people see the right things', 'Pay, prices and personal details open only for roles that need them.'],
  ['Works where you work', `${brand.name} runs in the browser on a computer, tablet or phone. There is nothing to install.`],
  ['Start small', 'Begin with one team or one module and add the rest when you are ready.'],
];

export const solutions = [
  {
    slug: 'it-software',
    name: 'IT and software',
    intro: 'Quote a build, deliver it by milestone and support it afterwards.',
    points: [
      ['From scope to milestones', 'Turn a won deal into a project and split the work into milestones and tasks.', 'projects'],
      ['Support that stays with the customer', 'Keep each customer’s tickets beside their projects and contacts.', 'sales'],
      ['Hire for the next project', 'Track candidates and interviews while the pipeline shows what is coming.', 'recruitment'],
    ],
  },
  {
    slug: 'agencies',
    name: 'Agencies',
    intro: 'Run many small projects for many clients without losing track of the margin.',
    points: [
      ['Every pitch in one pipeline', 'See which proposals are waiting and who should follow up.', 'sales'],
      ['Costs beside the price', 'Link freelancers, licenses and travel to the project that caused them.', 'finance'],
      ['Know who is free', 'Check leave before you promise a client a launch date.', 'people'],
    ],
  },
  {
    slug: 'consulting',
    name: 'Consulting firms',
    intro: 'Keep long client relationships, careful quotations and part payments in order.',
    points: [
      ['The whole relationship', 'Contacts, calls, quotations and tickets sit on one customer page.', 'sales'],
      ['Bill in stages', 'Invoice as work is finished and record part payments as they arrive.', 'finance'],
      ['Limited access', 'Let each consultant see only their own clients and projects.', 'projects'],
    ],
  },
  {
    slug: 'startups',
    name: 'Startups',
    intro: 'Set up good habits early, without hiring someone to run the software.',
    points: [
      ['Replace the spreadsheets', 'Import your leads and carry on from there.', 'sales'],
      ['Your first HR system', 'Leave, attendance and employee records from the first hire.', 'people'],
      ['Money in view', 'See income, costs and unpaid invoices in one report.', 'finance'],
    ],
  },
  {
    slug: 'training',
    name: 'Training providers',
    intro: 'Manage inquiries, course projects and trainers in one place.',
    points: [
      ['Follow up every inquiry', 'Record where people heard of you and when to call them back.', 'sales'],
      ['Plan each program', 'Use a project for each course, with tasks for rooms, material and trainers.', 'projects'],
      ['Look after trainers', 'Keep records, leave and pay for the people who teach.', 'payroll'],
    ],
    note: `${brand.name} runs the business behind the training. It does not host online courses.`,
  },
  {
    slug: 'maintenance',
    name: 'Maintenance and field services',
    intro: 'Handle requests, plan the work and send the bill soon after.',
    points: [
      ['Requests as tickets', 'Record each problem with its priority and the person responsible.', 'sales'],
      ['Attendance from a phone', 'Staff clock in from the browser on their phone.', 'people'],
      ['Costs approved first', 'Parts and travel are submitted as expenses and checked by a manager.', 'finance'],
    ],
  },
];

/** Set `price` (for example '₹499') and `per` to show an amount. Without one, visitors are asked to get in touch. */
export const plans = [
  { slug: 'starter', name: 'Starter', team: 'Up to 10 people', size: '1-10', text: 'For small teams leaving spreadsheets behind.', price: null, per: null },
  { slug: 'growth', name: 'Growth', team: '11 to 50 people', size: '11-50', text: 'For companies with separate sales, project and HR teams.', price: null, per: null, popular: true },
  { slug: 'enterprise', name: 'Enterprise', team: 'More than 50 people', size: '51-200', text: 'For larger companies with more roles and approvals.', price: null, per: null },
];

export const faqs = [
  ['General', [
    [`What is ${brand.name}?`, 'One online workspace where a service company manages sales, projects, invoices, employees and payroll.'],
    ['Who is it for?', 'Companies that sell work instead of goods, such as agencies, IT firms and consultants. It does not manage stock.'],
    ['Do I need to install anything?', 'No. It runs in a current web browser on a computer, tablet or phone.'],
  ]],
  ['Getting started', [
    ['How do I start?', 'Create a workspace with your work email, confirm the address and invite your team. You become the first administrator.'],
    ['Can I bring my existing data?', 'You can import leads from a CSV file. Other records are added by hand for now. Tell us what you have, and we will say honestly what is possible.'],
    ['Can we begin with one module?', 'Yes. Use the parts you need and give each role only those permissions.'],
  ]],
  ['Features', [
    ['Does it calculate tax on salaries?', 'No. You enter allowances and deductions yourself. Income tax and statutory contributions are not calculated.'],
    ['Can customers pay invoices online?', 'Not yet. You send the invoice as a PDF and record the payments you receive.'],
    ['Are there timesheets or online courses?', 'No. Neither is available today.'],
    ['Which currency does it use?', 'You choose one currency for your workspace in the settings.'],
  ]],
  ['Pricing', [
    ['What does it cost?', 'It depends on the size of your team. Send us a message and we will reply with a price.'],
    ['Do I need a card for the trial?', 'No. We do not ask for payment details when you sign up.'],
  ]],
  ['Security', [
    ['Can other companies see our data?', 'No. Each company has its own workspace, and every request is checked against it.'],
    ['Can I limit what my staff see?', 'Yes. Use the ready-made roles or build your own. Pay and financial pages need their own permissions.'],
    ['Do you support two-step verification?', 'Yes, with any common authenticator app. Administrators can require it for everyone.'],
    ['Can we take our data out?', 'Yes. People with the export permission can download lists as CSV files.'],
  ]],
];

export const guides = [
  {
    slug: 'qualify-leads',
    title: 'Five questions that qualify a lead',
    topic: 'Sales',
    summary: 'Spend your time on inquiries that can become work.',
    feature: 'sales',
    body: [
      ['Ask early, not at the quotation', ['A quotation takes hours. A short call takes ten minutes. Ask these questions before you write anything down as a promise.']],
      ['The five questions', ['What should be different when this is finished? A clear answer means there is a real need.', 'Who else has to agree? Find the person who approves the money before you price the work.', 'When does it need to be ready, and why then? A real deadline has a reason behind it.', 'What have you set aside for it? Even a rough range tells you if the project fits.', 'What happens if you do nothing? If the answer is “not much”, the project may never start.'], true],
      ['Write down the answer that decides', ['Record the answers with the lead, and mark it qualified only when need, decision maker and budget are all known. For the others, set a reminder instead of keeping them in your head.']],
    ],
  },
  {
    slug: 'quotation-to-payment',
    title: 'From quotation to final payment without retyping',
    topic: 'Finance',
    summary: 'Where details go missing between sales, delivery and accounts.',
    feature: 'finance',
    body: [
      ['Every copy is a chance for an error', ['Many teams type the same customer, price and tax three times: in the quotation, the project plan and the invoice. When the numbers differ, someone has to find out which one is right.']],
      ['Keep one chain', ['Quote from line items, not from a finished total.', 'Start the project from the accepted quotation, so its value is what the customer agreed to.', 'Agree on billing points before work begins, for example one invoice per milestone.', 'Record part payments against the invoice, not in a separate list.'], true],
      ['Check once a week', ['Look at three things: accepted quotations without a project, finished milestones without an invoice, and invoices past their due date. Each one is money waiting for somebody to act.']],
    ],
  },
  {
    slug: 'leave-policy',
    title: 'Write a leave policy people understand',
    topic: 'People',
    summary: 'The decisions to make before the first request arrives.',
    feature: 'people',
    body: [
      ['Short rules get followed', ['Most arguments about leave come from cases nobody wrote down. One page is enough if it covers the common ones. Check it against the law where you operate, since minimum leave and public holidays differ.']],
      ['Decide these points', ['Which types of leave you offer, and how many days of each per year.', 'What happens to people who join halfway through the year.', 'Whether unused days carry over, and until when.', 'How early to ask, and who approves when the manager is away.', 'How to report sickness, and by what time.'], true],
      ['Make the balance visible', ['People plan better when they can see their remaining days. It also saves HR from answering the same question every week.']],
    ],
  },
  {
    slug: 'payroll-checklist',
    title: 'A calm month-end: the payroll checklist',
    topic: 'Payroll',
    summary: 'An order of work that catches mistakes before payday.',
    feature: 'payroll',
    body: [
      ['Start before the last day', ['Payroll is stressful when attendance, leave and salary changes are all settled on the same afternoon. Spread the work over the final week.']],
      ['The order', ['Close open attendance corrections and leave requests.', 'Add joiners, leavers and salary changes, with their dates.', 'Prepare the payroll and compare the total with last month. Explain every large difference.', 'Check tax and statutory deductions with your accountant.', 'Have a second person approve it, then pay.', 'Share the slips on the same day.'], true],
      ['Do not skip the second person', ['The person who prepares the numbers has looked at them for hours. Someone fresh finds the extra zero.']],
    ],
  },
  {
    slug: 'leaving-spreadsheets',
    title: 'Moving off spreadsheets, one team at a time',
    topic: 'Getting started',
    summary: 'A sequence that keeps daily work going while you switch.',
    feature: 'projects',
    body: [
      ['Do not move everything at once', ['A big switch on one day means every team learns at the same time, and nobody can help the others. Pick one team with a clear problem and a person who wants to fix it.']],
      ['A sequence that works', ['Clean the list first. Remove old leads and merge doubles while they are still in the spreadsheet.', 'Move open work only. Old records can stay in the archive file.', 'Choose a date after which the spreadsheet is read-only.', 'Meet after two weeks, fix what annoys people, then invite the next team.'], true],
      ['Know when you are done', ['You are finished when a question such as “who owes us money?” has one place to look.']],
    ],
  },
];

export const bySlug = (list, slug) => list.find((item) => item.slug === slug);
