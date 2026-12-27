import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

const SYSTEM_CHROME = '/usr/bin/google-chrome';
const useSystemChrome = fs.existsSync(SYSTEM_CHROME);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3000',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    permissions: ['camera', 'microphone'],
    launchOptions: {
      ...(useSystemChrome ? { executablePath: SYSTEM_CHROME } : {}),
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
  projects: [
    {
      name: 'mobile-light',
      use: {
        colorScheme: 'light',
      },
    },
    {
      name: 'mobile-dark',
      use: {
        colorScheme: 'dark',
      },
    },
  ],
  webServer: {
    command: 'NEXT_PUBLIC_FIXTURES=1 ./node_modules/.bin/next start -p 3000',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
