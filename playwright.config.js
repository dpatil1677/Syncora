import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:4173';
// CI downloads Chromium. On a computer that has Chrome, set BROWSER_CHANNEL=chrome to use it instead.
const channel = process.env.BROWSER_CHANNEL || undefined;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [['list']],
  use: { baseURL: url, trace: 'retain-on-failure', channel },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel } },
    { name: 'phone', use: { ...devices['Pixel 7'], channel }, grep: /@phone/ },
  ],
  webServer: { command: 'node e2e/server.js', url: `${url}/api/health`, reuseExistingServer: false, timeout: 60_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 } },
});
