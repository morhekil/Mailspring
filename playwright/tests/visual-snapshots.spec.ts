import { test, expect, ElectronApplication, Page } from '@playwright/test';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import {
  clickSidebarFolder,
  closeApp,
  launchApp,
  openThread,
  prepareTestConfigDir,
  threads,
} from '../helpers';

let electronApp: ElectronApplication;
let mainWindow: Page;
let configDir: string;

test.beforeAll(async () => {
  configDir = prepareTestConfigDir();
  const body = fs.readFileSync(path.join(__dirname, '../fixtures/visual-booking-email.html'), 'utf8');
  const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
  try {
    // The shared fixture puts message 33 first in the default Inbox order.
    db.prepare('UPDATE MessageBody SET value = ? WHERE id = ?').run(body, 'message-000033');
  } finally {
    db.close();
  }
  ({ electronApp, mainWindow } = await launchApp(configDir));
});

test.afterAll(async () => {
  await closeApp(electronApp, configDir);
});

const themes = ['ui-light', 'ui-dark'] as const;
const layouts = ['split', 'list', 'splitVertical'] as const;

type VisualRenderer = typeof window & {
  AppEnv: { config: { set(key: string, value: string | boolean): void } };
  $m: { WorkspaceStore: { _onSelectLayoutMode(mode: string): void } };
};

async function setThemeAndLayout(theme: (typeof themes)[number], layout: (typeof layouts)[number]) {
  await mainWindow.evaluate(
    ([theme, layout]) => {
      const w = window as VisualRenderer;
      w.AppEnv.config.set('core.appearance.useSystemAccent', false);
      w.AppEnv.config.set('core.theme', theme);
      w.$m.WorkspaceStore._onSelectLayoutMode(layout);
    },
    [theme, layout] as const
  );
  await expect(mainWindow.locator(`.layout-mode-${layout}`)).toBeVisible();
}

for (const theme of themes) {
  for (const layout of layouts) {
    test(`visual: ${theme} / ${layout}`, async () => {
      await setThemeAndLayout(theme, layout);

      await clickSidebarFolder(mainWindow, 'Inbox');
      await openThread(mainWindow, 0);

      const message = mainWindow.locator('#message-list [role="listitem"][aria-current="true"]');
      const body = message.frameLocator('iframe');
      await expect(body.getByRole('heading', { name: 'Your workshop booking' })).toBeInViewport();
      await expect(message.locator('iframe')).toHaveCSS(
        'color-scheme',
        theme === 'ui-dark' ? 'dark' : 'light'
      );

      const participants = mainWindow.getByRole('complementary', { name: 'Contact information' });
      await participants.getByRole('button', { name: '3 participants' }).click();
      await expect(participants.getByRole('button', { name: /sender@example\.test/ })).toBeVisible();

      if (layout !== 'list') {
        await expect(mainWindow.getByText(/Encountered an error while syncing/)).toBeVisible();
      }

      if (layout === 'splitVertical') {
        // Opening a folder message scrolls to its header. Include the subject above it.
        await message.locator('.message-header').first().hover();
        await mainWindow.mouse.wheel(0, -900);
        const row = threads(mainWindow).first();
        await row.hover();
        await expect(row.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
      }
      await expect(mainWindow.locator('#message-list .message-subject')).toBeInViewport();

      await expect(mainWindow).toHaveScreenshot(`${theme}-${layout}.png`, {
        maxDiffPixelRatio: 0.01,
      });
    });
  }
}
