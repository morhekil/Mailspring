import { once } from 'events';
import fs from 'fs';
import Database from 'better-sqlite3';
import path from 'path';
import { expect, test } from '@playwright/test';
import { clickSidebarFolder, launchApp, prepareTestConfigDir, threads } from '../helpers';
import type { QueuedTask } from '../renderer-types';

const selectedId = 'message-000001';
const source = 'mail1';
const destination = 'mail2';
const nestedPath =
  'Travel/Spain/Trips and receipts/2026/International reservations/Last-minute changes';

for (const entry of ['picker', 'sidebar'] as const) {
  test(`moves the selected message to a different account through the ${entry}`, async () => {
    const profile = prepareTestConfigDir({
      accountCount: 2,
      threadCount: 12,
      groupByConversation: false,
    });
    const db = new Database(path.join(profile, 'edgehill.db'));
    try {
      db.prepare(
        "UPDATE Folder SET path = ?, data = json_set(data, '$.path', ?) WHERE id IN ('mail1-spain', 'mail2-spain')"
      ).run(nestedPath, nestedPath);
      db.prepare(
        "UPDATE Folder SET path = ?, data = json_set(data, '$.path', ?) WHERE id = 'mail1-archived'"
      ).run('INBOX/account2', 'INBOX/account2');
    } finally {
      db.close();
    }
    const { electronApp, mainWindow, configDir } = await launchApp(profile);
    try {
      await mainWindow.evaluate(() => {
        const { TaskQueue } = require('mailspring-exports');
        const fs = require('fs');
        const tasks: ReturnType<QueuedTask['toJSON']>[] = [];
        let finishImport;
        const imported = new Promise((resolve) => (finishImport = resolve));
        Object.assign(window, { transferTasks: tasks, finishImport });
        TaskQueue.queueAndWaitForLocal = async (
          task: QueuedTask & {
            filepath?: string;
            status: string;
          }
        ) => {
          tasks.push(task.toJSON());
          if (task.constructor.name === 'GetMessageRFC2822Task') {
            if (!task.filepath) throw new Error('The export task has no file path');
            fs.writeFileSync(task.filepath, 'Subject: Synthetic\r\n\r\nTest message\r\n');
          }
          task.status = 'remote';
          return task;
        };
        TaskQueue.waitForPerformRemote = async (task: QueuedTask) => {
          if (task.constructor.name === 'ImportMessagesTask') {
            return imported;
          }
          return { ...task, status: 'complete' };
        };
      });
      const queued = () => mainWindow.evaluate(() => (window as any).transferTasks);
      await clickSidebarFolder(mainWindow, 'Inbox');
      const row = threads(mainWindow).filter({ hasText: 'thread-000001' });
      await row.click();
      if (entry === 'picker') {
        await mainWindow.getByRole('button', { name: 'Move to Folder' }).click();
        const picker = mainWindow.locator('.category-picker-popover');
        const input = picker.getByRole('combobox');
        await expect(input).toBeFocused();
        await expect(
          picker.getByRole('option').filter({ hasText: /Inbox.*account2@example\.test/s })
        ).toHaveCount(1);
        await input.fill('account2');
        await expect(picker.locator('.category-item:not(.category-create-new)')).toHaveText([
          'INBOX/account2',
        ]);
        await input.fill('Travel reservations changes');
        await expect(picker.getByRole('option').filter({ hasText: nestedPath })).toHaveCount(2);
        const option = picker
          .getByRole('option')
          .filter({ hasText: nestedPath })
          .filter({ hasText: 'account2@example.test' });
        const id = await option.getAttribute('id');
        if (id === null) throw new Error('The move destination has no id');
        if ((await input.getAttribute('aria-activedescendant')) !== id)
          await input.press('ArrowDown');
        await expect(input).toHaveAttribute('aria-activedescendant', id);
        const textStartsAfterSearchIcon = await input.evaluate((element) => {
          const style = getComputedStyle(element);
          return (
            parseFloat(style.paddingInlineStart) >=
            parseFloat(style.backgroundPositionX) + parseFloat(style.backgroundSize)
          );
        });
        expect(textStartsAfterSearchIcon).toBe(true);
        const label = option.locator('.category-display-name');
        expect(await label.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
          true
        );
        await picker.screenshot({ path: test.info().outputPath('move-picker.png') });
        await input.press('Enter');
      } else {
        const target = mainWindow.locator(
          '.account-sidebar .name[title="Travel – account2@example.test"]'
        );
        await expect(target).toBeVisible();
        await row.dragTo(target);
      }
      await expect.poll(queued).toEqual([
        expect.objectContaining({
          __cls: 'GetMessageRFC2822Task',
          aid: source,
          messageId: selectedId,
        }),
        expect.objectContaining({
          __cls: 'ImportMessagesTask',
          aid: destination,
          categoryId: entry === 'picker' ? 'mail2-spain' : 'mail2-travel',
        }),
      ]);
      await mainWindow.evaluate(() =>
        (window as any).finishImport({ status: 'complete', verified: true })
      );
      await expect
        .poll(async () => (await queued())[2])
        .toMatchObject({
          __cls: 'ChangeFolderTask',
          aid: source,
          messageIds: [selectedId],
          folder: { id: 'mail1-trash' },
        });
    } finally {
      const process = electronApp.process();
      if (process.exitCode === null && process.signalCode === null) {
        // This test verifies intercepted tasks. Quitting Electron is covered separately.
        const exited = once(process, 'exit');
        process.kill('SIGKILL');
        await exited;
      }
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  });
}
