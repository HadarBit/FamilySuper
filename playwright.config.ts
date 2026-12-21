import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3100',
    ...devices['iPhone 13'],
    browserName: 'chromium',
    channel: process.env.E2E_CHANNEL ?? 'chrome',
    locale: 'he-IL',
    screenshot: 'only-on-failure',
    // Only for sandboxes that reach the internet through a proxy.
    launchOptions: process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {},
  },
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npx next start -p 3100',
    url: 'http://localhost:3100',
    reuseExistingServer: true,
  },
});
