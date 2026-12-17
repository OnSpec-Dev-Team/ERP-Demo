// Playwright settings for the end-to-end tests in e2e/.
// Run: npm run e2e   (add --headed to watch the browser, --ui for the step-by-step runner)
const { defineConfig } = require('@playwright/test');

const PORT = 3199;
// Slow motion: with --headed each browser action waits 600 ms so you can follow it. Hidden runs stay fast.
const SLOW = process.argv.includes('--headed') ? 600 : 0;

module.exports = defineConfig({
  testDir: 'e2e',
  // The scripts follow one story through the departments, so they run one after another, never in parallel.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 5_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:' + PORT,
    viewport: { width: 1400, height: 950 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: { slowMo: SLOW },
  },
  // Starts a fresh test server (new sample data) before the tests, and stops it after.
  webServer: {
    command: 'node scripts/e2e-server.js',
    url: 'http://localhost:' + PORT + '/api/master',
    reuseExistingServer: false,
    timeout: 30_000,
    env: { E2E_PORT: String(PORT) },
  },
});
