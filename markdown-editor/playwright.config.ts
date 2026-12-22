import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Playwright empties its output directory at the start of a run, so runs at the same time need
// separate ones. Workers inherit the variable and load this file again.
process.env.MARKDOWN_EDITOR_RUN ??= String(process.pid);

export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  outputDir: join(tmpdir(), 'markdown-editor-tests', process.env.MARKDOWN_EDITOR_RUN),
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    actionTimeout: 5_000,
    ...devices['Desktop Chrome'],
    permissions: ['clipboard-read', 'clipboard-write'],
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm start',
    url: 'http://127.0.0.1:4173/harness.html',
    reuseExistingServer: true,
  },
});
