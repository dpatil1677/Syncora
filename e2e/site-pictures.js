/* global document, createImageBitmap */
// Takes the pictures of the app that the public site shows: `npm run site:pictures`.
// Uses a temporary database with the sample companies. Run it again after changing how those screens look.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const PORT = 4174;
const url = `http://localhost:${PORT}`;
const target = fileURLToPath(new URL('../client/src/assets/shots/', import.meta.url));
/** name, path, and what to do there first */
const shots = [
  ['dashboard', '/app'],
  ['deals', '/app/crm/deals'],
  ['project', '/app/erp/projects', (main) => main.locator('table a').first().click()],
  ['finance', '/app/erp/reports'],
  ['leave', '/app/hr/leave'],
  ['payroll', '/app/hr/payroll', async (main, page) => {
    await main.getByRole('button', { name: 'Start payroll' }).click();
    await page.getByRole('button', { name: 'Calculate' }).click();
    await page.waitForURL(/payroll\/\w+/);
    await page.waitForTimeout(5000); // until the message has gone
  }],
  ['recruitment', '/app/hr/recruitment'],
];

mkdirSync(target, { recursive: true });
const server = spawn('node', [fileURLToPath(new URL('./server.js', import.meta.url))], { env: { ...process.env, E2E_PORT: String(PORT), E2E_SAMPLE_DATA: '1' }, stdio: 'inherit' });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 40) throw new Error('The test server did not start.');
    await new Promise((r) => setTimeout(r, 500));
  }
  const page = await browser.newPage({ viewport: { width: 1384, height: 760 }, deviceScaleFactor: 1.5, reducedMotion: 'reduce' });
  // Converts pictures away from the app, whose content policy refuses it.
  const converter = await browser.newPage();
  await page.goto(`${url}/login`);
  await page.getByLabel('Email').fill('admin@aster.example');
  await page.getByLabel('Password', { exact: true }).fill('syncora-demo-1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(/\/app$/);
  for (const [name, path, open] of shots) {
    await page.goto(url + path);
    await page.waitForLoadState('networkidle');
    if (open) {
      await open(page.locator('main'), page);
      await page.waitForLoadState('networkidle');
    }
    await page.waitForTimeout(400);
    // Without the side menu, so the pictures stay right when the logo changes.
    const png = await page.screenshot({ clip: { x: 264, y: 0, width: 1120, height: 700 } });
    const webp = await converter.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(data)).blob());
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      canvas.getContext('2d').drawImage(image, 0, 0);
      return canvas.toDataURL('image/webp', 0.84);
    }, `data:image/png;base64,${png.toString('base64')}`);
    writeFileSync(`${target}${name}.webp`, Buffer.from(webp.split(',')[1], 'base64'));
    console.log(`Saved ${name}.webp`);
  }
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
