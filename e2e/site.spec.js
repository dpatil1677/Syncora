/* global document, window */
import { expect, test } from '@playwright/test';

const PAGES = [
  '/', '/features', '/features/sales', '/features/projects', '/features/finance', '/features/people', '/features/payroll', '/features/recruitment', '/benefits', '/pricing',
  '/solutions', '/solutions/it-software', '/solutions/agencies', '/solutions/consulting', '/solutions/startups', '/solutions/training', '/solutions/maintenance',
  '/guides', '/guides/qualify-leads', '/guides/quotation-to-payment', '/guides/leave-policy', '/guides/payroll-checklist', '/guides/leaving-spreadsheets',
  '/faqs', '/about', '/contact', '/schedule-demo', '/free-trial', '/sitemap',
];

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

test('every public page opens, fits the screen, and links only to pages that exist @phone', async ({ page }) => {
  const links = new Set();
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).not.toHaveText('Page not found');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} is wider than the screen`).toBeLessThanOrEqual(0);
    for (const href of await page.locator('a[href^="/"]').evaluateAll((all) => all.map((a) => a.getAttribute('href').split('?')[0]))) links.add(href);
  }
  expect([...links].filter((l) => !PAGES.includes(l) && !['/login', '/register'].includes(l))).toEqual([]);
  // The sitemap leaves nothing out.
  await page.goto('/sitemap');
  await expect(page.getByRole('heading', { name: 'Sitemap', level: 1 })).toBeVisible();
  const listed = await page.locator('main a').evaluateAll((all) => all.map((a) => a.getAttribute('href')));
  expect(PAGES.filter((p) => p !== '/sitemap' && !listed.includes(p))).toEqual([]);
});

test('the menus lead to features and resources @phone', async ({ page, isMobile }) => {
  await page.goto('/');
  if (isMobile) await page.getByRole('button', { name: 'Menu' }).click();
  const menu = page.getByRole('banner');
  await menu.getByText('Features', { exact: true }).filter({ visible: true }).click();
  await menu.getByRole('link', { name: /^Payroll/ }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Payroll' })).toBeVisible();
  await expect(page).toHaveTitle(/^Payroll/);
  if (isMobile) return;
  // Escape closes a menu and returns to its button.
  await menu.getByRole('button', { name: 'Resources' }).press('Enter');
  await expect(menu.getByRole('link', { name: /^Guides/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu.getByRole('link', { name: /^Guides/ })).toBeHidden();
  await expect(menu.getByRole('button', { name: 'Resources' })).toBeFocused();
});

test('a visitor asks for a demo, after fixing what was missing @phone', async ({ page }) => {
  await page.goto('/schedule-demo');
  await page.getByRole('button', { name: 'Request demo' }).click();
  await expect(page.getByText('Choose your team size')).toBeVisible();
  await expect(page.getByLabel('Your name')).toBeFocused();
  await page.getByLabel('Your name').fill('Vera Visitor');
  await page.getByRole('textbox', { name: 'Company' }).fill('Visitor Ltd');
  await page.getByLabel('Work email').fill('vera@visitor.example');
  await page.getByLabel('Team size').selectOption('11-50');
  await page.getByLabel('Payroll', { exact: true }).check();
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('Preferred day').fill(day);
  await page.getByLabel('Time of day').selectOption('afternoon');
  await page.getByRole('button', { name: 'Request demo' }).click();
  await expect(page.getByRole('heading', { name: 'Your request has arrived' })).toBeVisible();
  await expect(page.getByText('vera@visitor.example')).toBeVisible();
});

test('pricing leads to a message about that plan', async ({ page }) => {
  await page.goto('/pricing');
  await page.getByRole('link', { name: /Get a price for Growth/ }).click();
  await expect(page.getByLabel('Message')).toHaveValue(/Growth plan/);
  await page.getByLabel('Your name').fill('Vera Visitor');
  await page.getByRole('textbox', { name: 'Company' }).fill('Visitor Ltd');
  await page.getByLabel('Work email').fill('vera@visitor.example');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('heading', { name: 'Your message has arrived' })).toBeVisible();
});

test('the trial leads to sign-up, and the questions can be searched', async ({ page }) => {
  await page.goto('/free-trial');
  await page.getByRole('link', { name: 'Create your workspace' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await page.goto('/faqs');
  await page.getByLabel('Search the questions').fill('timesheets');
  await expect(page.getByText('Are there timesheets or online courses?')).toBeVisible();
  await expect(page.getByText('Do I need to install anything?')).toBeHidden();
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('the public site opens even when the server cannot be reached', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/pricing');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
