import { defineConfig, devices } from '@playwright/test';

/**
 * The browser tests: real screens, real API, one match.
 *
 * Nothing is started from here. The API with its database and Redis, and the
 * production build of this app, are brought up by the workflow that runs this
 * (.github/workflows/web-e2e.yml) and the test is pointed at them, because
 * what is being tested is the production build — not `next dev`, which
 * behaves differently in exactly the places that matter: the server
 * components, the bundling, and the environment baked in at build time.
 *
 * One worker, serial: there is one match, and it is played from beginning to
 * end. Retries are off on purpose — a flaky live-match test is worse than no
 * live-match test, because it teaches people to re-run it. If something here
 * is unreliable, the reliability is the bug.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: process.env.E2E_WEB_URL ?? 'http://127.0.0.1:3001',
    // Kept for every run rather than only on failure: when this fails in CI
    // nobody can open the screen and look, and the trace is the only way to
    // see what the player was actually shown.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    ...devices['Desktop Chrome'],
  },
});
