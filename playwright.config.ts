import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    channel: 'chrome',
  },
  projects: [
    {
      name: 'chrome',
      testIgnore: '**/demo-song.spec.ts',
      use: { baseURL: 'http://127.0.0.1:4174', channel: 'chrome' },
    },
    {
      name: 'demo',
      testMatch: '**/demo-song.spec.ts',
      use: { baseURL: 'http://127.0.0.1:4173', channel: 'chrome' },
    },
  ],
  webServer: [
    {
      command: 'npm run dev:e2e',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npm run dev',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
