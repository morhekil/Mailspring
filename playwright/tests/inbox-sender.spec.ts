import { ElectronApplication, expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'path';
import { clickSidebarFolder, closeApp, launchApp, prepareTestConfigDir } from '../helpers';

declare const AppEnv: { commands: { dispatch(command: string): void } };

test('an individual message shows its sender in Inbox and its recipient in Sent', async () => {
  const dir = prepareTestConfigDir({ accountCount: 2, threadCount: 7, groupByConversation: false });
  let electronApp: ElectronApplication | undefined;
  try {
    const id = 'message-000006';
    const db = new Database(path.join(dir, 'edgehill.db'), { fileMustExist: true });
    try {
      // This message already belongs to both Inbox and Sent in the first account.
      const row = db.prepare('SELECT data FROM Message WHERE id = ?').get(id) as { data: string };
      const message = JSON.parse(row.data);
      message.from = message.to;
      message.to = [{ name: 'Test Recipient', email: 'recipient@example.test' }];
      db.prepare('UPDATE Message SET data = ? WHERE id = ?').run(JSON.stringify(message), id);
    } finally {
      db.close();
    }

    const app = await launchApp(dir);
    electronApp = app.electronApp;
    const page = app.mainWindow;
    const row = page.locator(`#list-item-${id}`);
    const participants = row.locator('.participants');
    const otherAccountRow = page.locator('#list-item-message-000003');
    const check = expect.configure({ soft: true, timeout: 2_000 });

    await expect(otherAccountRow).toBeVisible();
    await expect(row).toBeVisible();
    await check(participants).toHaveText('You');
    await check(row).toHaveAccessibleName(/^You,/);

    await page.evaluate(() => AppEnv.commands.dispatch('window:select-account-1'));
    await expect(otherAccountRow).toHaveCount(0);
    await expect(row).toBeVisible();
    await check(participants).toHaveText('You');
    await check(row).toHaveAccessibleName(/^You,/);

    await clickSidebarFolder(page, 'Sent');
    await expect(page.locator('.account-sidebar [aria-selected="true"] .name')).toHaveText('Sent');
    await expect(participants).toHaveText('Test Recipient');
    await expect(row).toHaveAccessibleName(/^Test Recipient,/);
  } finally {
    await closeApp(electronApp, dir);
  }
});
