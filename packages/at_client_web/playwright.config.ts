import { defineConfig, type Project } from '@playwright/test';
import { e2eBaseUrl, e2ePort, externalBaseUrl, INSECURE_HOST } from './e2e/base-url.mjs';

// Set to use a server that is already running; an empty value counts as unset.
const externalBaseURL = externalBaseUrl();
const baseURL = e2eBaseUrl();

const bridgeProject: Project = { name: 'bridge', testMatch: ['bridge.spec.ts'] };

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    browserName: 'chromium',
    headless: true,
    baseURL,
    // Maps a name to the loopback server that Chromium, unlike localhost, treats as insecure over http.
    launchOptions: { args: [`--host-resolver-rules=MAP ${INSECURE_HOST} 127.0.0.1`] },
  },
  // The keyless real-bridge suite, and the only one `npm run e2e` runs (the
  // script selects `--project=bridge`).
  projects: [
    bridgeProject,
  ],
  webServer:
    externalBaseURL === undefined
      ? {
          command: 'node e2e/server.mjs',
          url: `http://127.0.0.1:${e2ePort()}/`,
          reuseExistingServer: false,
        }
      : undefined,
});
