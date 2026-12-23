import { expect, test } from '@playwright/test';
import { clickSidebarFolder, closeApp, launchApp, prepareTestConfigDir, threads } from '../helpers';
import type { QueuedTask } from '../renderer-types';

test('reuses the last successful Move to destination by keyboard', async ({}, testInfo) => {
  const { electronApp, mainWindow, configDir } = await launchApp(
    prepareTestConfigDir({ accountCount: 2, threadCount: 12, groupByConversation: false })
  );
  try {
    await mainWindow.evaluate(() => {
      const { Actions, TaskQueue } = require('mailspring-exports');
      const moves: ReturnType<QueuedTask['toJSON']>[] = [];
      Actions.queueTask.listen((task: QueuedTask) => {
        if (task.constructor.name === 'ChangeFolderTask') moves.push(task.toJSON());
      });
      TaskQueue.queueAndWaitForLocal = async (task: QueuedTask) => {
        Actions.queueTask(task);
        return { ...task, status: 'remote' };
      };
      TaskQueue.waitForPerformRemote = async () => ({ status: 'complete' });
      Object.assign(window, { moves });
    });
    const queuedMoves = () => mainWindow.evaluate(() => (window as any).moves);
    const picker = mainWindow.locator('.category-picker-popover');
    const input = picker.getByRole('combobox');
    const options = picker.getByRole('option');
    const openPicker = async (threadId: string) => {
      await threads(mainWindow).filter({ hasText: threadId }).click();
      await mainWindow.getByRole('button', { name: 'Move to Folder' }).click();
      await expect(input).toBeFocused();
    };

    await clickSidebarFolder(mainWindow, 'Inbox');
    await openPicker('thread-000001');
    await input.fill('Travel Spain');
    await expect(options.filter({ hasText: 'Travel/Spain' })).toHaveCount(2);
    await input.fill('account1 Archived');
    await picker.getByRole('option', { name: 'Archived account1@example.test', exact: true }).click();
    await expect.poll(queuedMoves).toMatchObject([
      { messageIds: ['message-000001'], folder: { id: 'mail1-archived' } },
    ]);

    await openPicker('thread-000002');
    const recent = options.first();
    await expect(recent).toContainText('Archived');
    await expect(recent).toContainText('account1@example.test');
    await expect(options.filter({ hasText: 'Archived' })).toHaveCount(2);
    await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
    await input.press('ArrowDown');
    const id = await recent.getAttribute('id');
    if (id === null) throw new Error('The recent destination has no id');
    await expect(input).toHaveAttribute('aria-activedescendant', id);
    await picker.screenshot({ path: testInfo.outputPath('recent-picker.png') });
    await input.press('Enter');
    await expect(picker).toBeHidden();
    await expect.poll(queuedMoves).toMatchObject([
      { messageIds: ['message-000001'], folder: { id: 'mail1-archived' } },
      { messageIds: ['message-000002'], folder: { id: 'mail1-archived' } },
    ]);
  } finally {
    await closeApp(electronApp, configDir);
  }
});
