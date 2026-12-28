import { defineConfig } from '@playwright/test';

const withFirebase = process.env.FIRESTORE_EMULATOR_HOST !== undefined;

export default defineConfig({
  testDir: 'tests/browser',
  testMatch: withFirebase ? 'firebase.test.js' : 'local.test.js',
  timeout: 30_000,
  use: {
    actionTimeout: 5000,
    // Set CHROME_PATH to use a Chrome that is already installed.
    launchOptions: { executablePath: process.env.CHROME_PATH },
    baseURL: 'http://127.0.0.1:5199',
    timezoneId: 'America/Chicago',
    locale: 'en-US',
  },
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5199 --strictPort',
    url: 'http://127.0.0.1:5199',
    env: { VITE_USE_EMULATORS: String(withFirebase), VITE_LOCAL_ONLY: String(!withFirebase) },
  },
});
