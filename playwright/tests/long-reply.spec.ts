import { expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'path';
import { closeApp, launchApp, prepareTestConfigDir, threads } from '../helpers';
import type { QueuedTask } from '../renderer-types';

for (const method of ['footer', 'header', 'shortcut', 'slow footer'] as const) {
  test(`${method} Reply reveals the editor above a long message in descending order`, async () => {
    const configDir = prepareTestConfigDir({ threadCount: 2 });
    let electronApp: Awaited<ReturnType<typeof launchApp>>['electronApp'] | undefined;
    try {
      const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
      try {
        db.prepare('UPDATE MessageBody SET value = ? WHERE id = ?').run(
          '<p>A paragraph in the long message.</p>'.repeat(120) + '<p>End of the message.</p>',
          'message-000001'
        );
      } finally {
        db.close();
      }

      const app = await launchApp(configDir);
      electronApp = app.electronApp;
      const { mainWindow } = app;
      await mainWindow.evaluate((method) => {
        const app = window as any;
        app.AppEnv.config.set('core.sending.defaultReplyType', 'reply');
        app.AppEnv.config.set('core.reading.descendingOrderMessageList', true);
        if (method === 'slow footer') {
          const { TaskQueue } = app.$m;
          const waitForPerformLocal = TaskQueue.waitForPerformLocal.bind(TaskQueue);
          TaskQueue.waitForPerformLocal = async (task: QueuedTask) => {
            if (task.constructor.name === 'SyncbackDraftTask') {
              await new Promise((resolve) => setTimeout(resolve, 3500));
            }
            return waitForPerformLocal(task);
          };
        }
      }, method);
      await threads(mainWindow).filter({ hasText: 'thread-000001' }).click();

      const rows = mainWindow.locator('#message-list [role="listitem"]');
      const message = rows.first();
      const lastParagraph = message.frameLocator('iframe').getByText('End of the message.');
      await expect(lastParagraph).toBeVisible();
      await expect(lastParagraph).not.toBeInViewport();
      await message.locator('.message-header').hover();
      await mainWindow.mouse.wheel(0, 12_000);
      await expect(lastParagraph).toBeInViewport();

      if (method === 'header') {
        await message.getByRole('button', { name: 'Reply', exact: true }).click();
      } else if (method === 'shortcut') {
        await mainWindow.keyboard.press('r');
      } else {
        await mainWindow.locator('#message-list .footer-reply-area-wrap').click();
      }

      const editor = rows.first().locator('.composer-outer-wrap [contenteditable="true"]');
      await expect(editor.locator(':scope > :first-child')).toBeInViewport({ ratio: 1 });
      await expect(editor).toBeFocused();
      await mainWindow.keyboard.type('A visible reply');
      await expect(editor).toContainText('A visible reply');
    } finally {
      await closeApp(electronApp, configDir);
    }
  });
}
