import { defineConfig, devices } from '@playwright/test';

// The check of the packed portal build (`npm run e2e:portal`, after `npm run
// build:portal` and `npm run zip:portal`; docs/portal-build.md). Apart from
// playwright.config.ts, whose suite runs against the dev server: this one
// unpacks the zip and serves it as a portal would.
// The port stays clear of the other suite's (4173, 8790), docs:shots' (4290,
// 4291) and `npm run dev`'s (5173). Must match PORT in tests/portal/portal.spec.ts.
const PORT = 4390;

export default defineConfig({
  testDir: './tests/portal',
  timeout: 60_000,
  // Side by side, unlike the other suite: the long tests run on a faked clock
  // and the two in real time wait for no more than the start of a run.
  fullyParallel: true,
  workers: 3,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    locale: 'en-US',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // No name but this machine's resolves, so nothing the tests open can
        // reach the network, whatever the page asks for.
        launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] },
      },
    },
  ],
  webServer: {
    command: 'node tests/portal/support/server.mjs',
    url: `http://127.0.0.1:${PORT}/play/zintori/index.html`,
    env: { PORTAL_PORT: String(PORT) },
    // Never reused: it holds the zip as it was when it started.
    reuseExistingServer: false,
    timeout: 30_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
});
