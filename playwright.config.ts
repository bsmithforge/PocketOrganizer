// Tests the built app in a real browser. Run "npm run build" first.

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'
import { setupCode } from './test/browser/people.ts'

// TEST_PORT lets two copies of the code test at the same time.
const port = Number(process.env.TEST_PORT) || 3918
// Set in this process before the workers start, so that they all find the same folder. Tests of themes put theirs in it.
process.env.TEST_DATA_DIR ||= mkdtempSync(join(tmpdir(), 'pocketorganizer-browser-'))
const dataDir = process.env.TEST_DATA_DIR

export default defineConfig({
  testDir: 'test/browser',
  reporter: 'list',
  // One install is shared by every test, so they take turns, and setting it up comes first.
  workers: 1,
  projects: [
    { name: 'setup', testMatch: 'setup.spec.ts' },
    { name: 'everything else', testIgnore: 'setup.spec.ts', dependencies: ['setup'] },
  ],
  use: {
    baseURL: `http://localhost:${port}`,
    // BROWSER=chrome uses the Chrome already on your computer instead of Playwright's own.
    channel: process.env.BROWSER || undefined,
  },
  webServer: {
    command: 'node dist/server/main.js',
    url: `http://localhost:${port}/api/v1/health`,
    env: {
      PORT: String(port),
      DATA_DIR: dataDir,
      SETUP_CODE: setupCode,
    },
  },
})
