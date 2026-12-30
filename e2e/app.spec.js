/* global document, window */
import { createHmac, randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';

const PASSWORD = 'correct-horse-battery';
const unique = (label) => `${label}-${randomBytes(4).toString('hex')}@example.com`;
const mailTo = async (page, to) => (await page.request.get(`/test-mail?to=${encodeURIComponent(to)}`)).json();

/** Signs up through the real pages and lands on the dashboard. */
async function signUp(page, company = 'Playwright Co') {
  const email = unique('owner');
  await page.goto('/register');
  await page.getByLabel('Company name').fill(company);
  await page.getByLabel('Your name').fill('Olive Owner');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const { token } = await mailTo(page, email);
  await page.goto(`/verify-email#token=${token}`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page).toHaveURL(/\/app$/);
  return { email };
}
async function signIn(page, email, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
async function addLead(page, name) {
  await page.goto('/app/crm/leads');
  await page.getByRole('button', { name: 'Add lead' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByRole('button', { name: 'Add lead' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}
function totp(base32) {
  const bits = [...base32.replace(/\s/g, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  return (offset = 0) => {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
    const mac = createHmac('sha1', key).update(counter).digest();
    return String((mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
  };
}

test.beforeEach(({ page }) => {
  // Any crash or script error fails the test, whatever it was checking.
  page.on('pageerror', (error) => {
    throw error;
  });
});

test('sign up, stay signed in after a reload, and sign out @phone', async ({ page, isMobile }) => {
  const { email } = await signUp(page);
  await page.reload();
  await expect(page).toHaveURL(/\/app$/);
  if (isMobile) await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, email, 'wrong-password');
  await expect(page.getByRole('alert')).toContainText('incorrect');
});

test('a lead becomes a deal, and search finds it with the keyboard', async ({ page }) => {
  await signUp(page);
  await addLead(page, 'Zelda Prospect');
  await page.getByRole('button', { name: /Convert/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Deal title').fill('Zelda website');
  await dialog.getByLabel(/^Value/).fill('50000');
  await dialog.getByRole('button', { name: /Convert|Create/ }).click();
  await expect(page.getByRole('heading', { name: 'Zelda website' })).toBeVisible();

  await page.keyboard.press('ControlOrMeta+k');
  const search = page.getByRole('combobox', { name: 'Search everything' });
  await expect(search).toBeFocused();
  await search.fill('zelda');
  await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option')).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Zelda Prospect' })).toBeVisible();
});

test('a deal shows its next step and moves along the stage bar @phone', async ({ page }) => {
  await signUp(page);
  await addLead(page, 'Nora Next');
  await page.getByRole('button', { name: /Convert/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Deal title').fill('Nora website');
  await dialog.getByLabel(/^Value/).fill('50000');
  await dialog.getByRole('button', { name: /Convert|Create/ }).click();

  await page.getByRole('button', { name: 'Plan next step' }).click();
  await dialog.getByLabel('Subject').fill('Send the price');
  await dialog.getByLabel('When').fill('2026-01-05T10:00');
  await dialog.getByRole('button', { name: 'Plan next step' }).click();
  await expect(dialog).toBeHidden();
  const activity = page.getByRole('checkbox', { name: /Send the price/ });
  await expect(activity).not.toBeChecked();

  const stages = page.getByRole('list', { name: 'Stage' });
  await stages.getByRole('button', { name: 'Move to Proposal' }).click();
  await expect(stages.locator('[aria-current=step]')).toHaveText('Proposal');

  await page.goto('/app/crm/deals');
  const card = page.getByRole('region', { name: 'Proposal' }).getByRole('listitem');
  await expect(card).toContainText('Send the price');
  await expect(card).toContainText('Overdue');
  await card.getByRole('link', { name: 'Nora website' }).click();

  // The next step and the activity list below stay in step, both ways.
  await page.getByRole('button', { name: 'Mark as done' }).click();
  await expect(page.getByText('Nothing is planned for this deal.')).toBeVisible();
  await expect(activity).toBeChecked();
  await activity.click();
  await expect(page.getByRole('button', { name: 'Mark as done' })).toBeVisible();

  await stages.getByRole('button', { name: 'Move to Won' }).click();
  await dialog.getByRole('button', { name: 'Mark as won' }).click();
  await expect(stages.locator('[aria-current=step]')).toHaveText('Won');
  await expect(page.getByRole('button', { name: 'Reopen deal' })).toBeVisible();
});

test('the dashboard lists what is due, and ticking it off can be undone @phone', async ({ page }) => {
  await signUp(page);
  await expect(page.getByText('No follow-ups due today.')).toBeVisible();
  await addLead(page, 'Dana Due');
  await page.getByRole('button', { name: 'Add activity' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Subject').fill('Call Dana back');
  await dialog.getByLabel('When').fill('2026-01-05T10:00');
  await dialog.getByRole('button', { name: 'Add activity' }).click();
  await expect(dialog).toBeHidden();

  await page.goto('/app');
  const complete = page.getByRole('checkbox', { name: 'Complete Call Dana back' });
  const reopen = page.getByRole('checkbox', { name: 'Reopen Call Dana back' });
  await expect(page.getByText(/^Overdue since/)).toBeVisible();
  // The figures below follow along.
  const due = page.getByRole('definition').nth(5);
  await expect(due).toHaveText('1');
  await complete.click();
  await expect(reopen).toBeChecked();
  await expect(due).toHaveText('0');
  await reopen.click();
  await expect(complete).not.toBeChecked();
  await complete.click();
  await expect(reopen).toBeChecked();
  await page.reload();
  await expect(page.getByText('No follow-ups due today.')).toBeVisible();
  // Nothing sticks out sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the dashboard lists today’s interviews and records their result @phone', async ({ page, request }) => {
  const { email } = await signUp(page);
  await expect(page.getByText('No follow-ups due today.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Interviews' })).toHaveCount(0);

  // Set up in a session of its own, so the page keeps its sign-in.
  const { accessToken, user, organization } = await (await request.post('/api/auth/login', { data: { email, password: PASSWORD } })).json();
  const add = async (path, data) => {
    const res = await request.post(`/api/hr${path}`, { data, headers: { Authorization: `Bearer ${accessToken}` } });
    expect(res.status()).toBe(201);
    return res.json();
  };
  const { job } = await add('/jobs', { title: 'Designer', openings: 1 });
  const { candidate } = await add('/candidates', { jobId: job.id, name: 'Cara Candidate', email: 'cara@example.com' });
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: organization.settings.timezone }).format(new Date());
  await add(`/candidates/${candidate.id}/interviews`, { date, time: '11:00', place: 'Room 2', interviewerId: user.id });

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Interviews 1' })).toBeVisible();
  await expect(page.getByText('Room 2')).toBeVisible();
  await page.getByRole('button', { name: 'Record result for Cara Candidate' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Your recommendation').selectOption({ index: 1 });
  await dialog.getByLabel('Feedback').fill('Clear answers');
  await dialog.getByRole('button', { name: 'Save result' }).click();
  await expect(page.getByText('Result saved', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await expect(page.getByText('No follow-ups due today.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Interviews' })).toHaveCount(0);
});

test('leads import from a file and export again', async ({ page }) => {
  await signUp(page);
  await page.goto('/app/crm/leads');
  await page.getByRole('button', { name: 'Import' }).click();
  const csv = 'Full name,Company,E-mail,Budget\r\n"Rao, Asha",Rao Textiles,asha@example.com,"50,000.50"\r\nNo Email,Solo,,\r\nBroken,,not-an-email,\r\nAsha twin,,ASHA@example.com,\r\n';
  await page.getByLabel('CSV file').setInputFiles({ name: 'leads.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).selectOption({ label: 'Full name' });
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByText('2 of 4 rows can be imported.')).toBeVisible();
  await expect(page.getByText(/Lead 3: Email/)).toBeVisible();
  await page.getByRole('button', { name: 'Import 2 leads' }).click();
  await expect(page.getByRole('link', { name: 'Rao, Asha' })).toBeVisible();

  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(file.suggestedFilename()).toMatch(/^leads-\d{4}-\d\d-\d\d\.csv$/);
  const text = Buffer.concat(await (await file.createReadStream()).toArray()).toString();
  expect(text).toContain('"Rao, Asha",Rao Textiles,asha@example.com');
  expect(text).toContain('50000.50,INR');
});

test('two-step verification protects the next sign-in', async ({ page }) => {
  const { email } = await signUp(page);
  await page.goto('/account');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
  await page.getByText('I cannot scan it').click();
  const code = totp(await page.getByRole('dialog').locator('p.break-all').innerText());
  await page.getByLabel('Code from the app').fill(code(-1));
  await page.getByRole('button', { name: 'Turn on' }).last().click();
  await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
  const recovery = await page.getByRole('dialog').getByRole('listitem').first().innerText();
  await page.getByLabel(/I saved these codes/).check();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, email);
  await expect(page.getByRole('heading', { name: 'One more step' })).toBeVisible();
  await page.getByLabel('Code', { exact: true }).fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('not right');
  await page.getByLabel('Code', { exact: true }).fill(recovery);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test('an invited employee sees only their own pages', async ({ page, browser }) => {
  await signUp(page, 'Invite Co');
  const email = unique('worker');
  await page.goto('/app/members');
  await page.getByRole('button', { name: 'Invite member' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('dialog').getByLabel('Role').selectOption({ label: 'Employee' });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${email}.`)).toBeVisible();

  const { token } = await mailTo(page, email);
  const worker = await (await browser.newContext({ baseURL: 'http://localhost:4173' })).newPage();
  await worker.goto(`/accept-invite#token=${token}`);
  await worker.getByLabel('Your name').fill('Will Worker');
  await worker.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await worker.getByRole('button', { name: 'Join workspace' }).click();
  await expect(worker).toHaveURL(/\/app$/);
  await expect(worker.getByRole('link', { name: 'My profile' })).toBeVisible();
  await expect(worker.getByRole('link', { name: 'Leads' })).toHaveCount(0);
  await worker.goto('/app/crm/leads');
  await expect(worker.getByText('You do not have access to this page')).toBeVisible();
});

test('two people editing the same record do not overwrite each other', async ({ page, context }) => {
  await signUp(page);
  await addLead(page, 'Shared Lead');
  const second = await context.newPage();
  await second.goto(page.url());
  await second.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('dialog').getByLabel('Company').fill('First edit');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('First edit').first()).toBeVisible();
  await second.getByRole('dialog').getByLabel('Company').fill('Second edit');
  await second.getByRole('button', { name: 'Save changes' }).click();
  await expect(second.getByRole('alert')).toContainText('Someone else changed this');
});

for (const half of [0, 1]) test(`every page opens without an error, and none is wider than the screen, part ${half + 1} of 2 @phone`, async ({ page }) => {
  test.setTimeout(60_000);
  await signUp(page);
  const problems = [];
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  const paths = await page.locator('nav[aria-label="Main"] a').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  expect(paths.length).toBeGreaterThan(20);
  for (const path of [...paths, '/account', '/workspaces', '/app/nowhere'].filter((_, i) => i % 2 === half)) {
    await page.goto(path);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.locator('main [role=status]').getByText('Loading')).toHaveCount(0);
    await expect(page.getByText('This page stopped working')).toHaveCount(0);
    const extra = await page.evaluate('document.documentElement.scrollWidth - window.innerWidth');
    if (extra > 1) problems.push(`${path} is ${extra}px too wide`);
  }
  expect(problems).toEqual([]);
});

test('losing the connection shows a message, and trying again works', async ({ page, context }) => {
  await signUp(page);
  await page.goto('/app/crm/leads');
  await page.getByRole('button', { name: 'Add lead' }).click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Offline Lead');
  await context.setOffline(true);
  await page.getByRole('dialog').getByRole('button', { name: 'Add lead' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not reach Syncora');
  await context.setOffline(false);
  await page.getByRole('dialog').getByRole('button', { name: 'Add lead' }).click();
  await expect(page.getByRole('heading', { name: 'Offline Lead' })).toBeVisible();
});

test('a platform administrator reads, updates and deletes requests from the site', async ({ page }) => {
  const visitor = unique('visitor');
  await page.request.post('/api/enquiries', { data: { kind: 'contact', name: 'Vera Inbox', email: visitor, company: 'Visitor Ltd', message: 'Do you import spreadsheets?' } });
  const { email } = await signUp(page);
  await page.request.post(`/test-super-admin?email=${encodeURIComponent(email)}`);
  await page.goto('/platform');
  await page.getByRole('button', { name: 'Requests from the site' }).click();
  const request = page.getByRole('listitem').filter({ hasText: visitor });
  await expect(request).toContainText('Do you import spreadsheets?');
  await request.getByRole('button', { name: 'Mark contacted' }).click();
  await expect(request.getByText('Contacted', { exact: true })).toBeVisible();
  await request.getByRole('button', { name: /Delete/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(request).toHaveCount(0);
});
