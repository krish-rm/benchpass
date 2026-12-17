import { defineConfig } from '@playwright/test';

const apiPort = process.env.BENCHPASS_API_PORT ?? '4000';
const webPort = process.env.BENCHPASS_WEB_PORT ?? '5173';

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: {
    timeout: 20_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    channel: 'chrome',
    headless: true,
    acceptDownloads: true,
    viewport: { width: 1440, height: 900 },
  },
  webServer: [
    {
      command: 'node apps/api/dist/index.js',
      env: { ...process.env, PORT: apiPort },
      url: `http://127.0.0.1:${apiPort}/api/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${webPort}`,
      cwd: './apps/web',
      env: { ...process.env, BENCHPASS_API_PORT: apiPort, BENCHPASS_WEB_PORT: webPort },
      url: `http://127.0.0.1:${webPort}`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
