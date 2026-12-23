import { expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'path';
import {
  installTaskCapture,
  waitForCapturedTask,
  closeApp,
  launchApp,
  prepareTestConfigDir,
  threads,
} from '../helpers';
import { captureSends, sendTasks } from '../markdown-helpers';
import type { QueuedTask } from '../renderer-types';

test('a reply to an older message appears newest during and after delivery', async () => {
  const configDir = prepareTestConfigDir({ threadCount: 4, groupByConversation: true });
  const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
  const threadId = 'thread-000003';
  const olderId = 'message-000002';
  const quotedText = 'This is the older message being quoted.';
  let electronApp: Awaited<ReturnType<typeof launchApp>>['electronApp'] | undefined;
  try {
    db.prepare(
      "UPDATE Message SET threadId = ?, data = json_set(data, '$.threadId', ?) WHERE id = ?"
    ).run(threadId, threadId, olderId);
    db.prepare('UPDATE MessageBody SET value = ? WHERE id = ?').run(
      `<p>${quotedText}</p>`,
      olderId
    );

    const app = await launchApp(configDir);
    electronApp = app.electronApp;
    const { mainWindow } = app;
    await captureSends(mainWindow);
    await installTaskCapture(electronApp);
    await mainWindow.evaluate(() => {
      const app = window as any;
      app.AppEnv.config.set('core.sending.defaultReplyType', 'reply');
      app.AppEnv.config.set('core.sending.sounds', false);
      app.$m.Actions.queueTask.listen((task: QueuedTask) => {
        if (task.constructor.name === 'SendDraftTask') app.heldReplySend = task;
      });
    });

    await threads(mainWindow).filter({ hasText: threadId }).click();
    const rows = mainWindow.locator('#message-list [role="listitem"]');
    await expect(rows).toHaveCount(2);
    await rows.first().locator('.message-item-wrap.collapsed').click();
    await rows.first().getByRole('button', { name: 'Reply', exact: true }).click();
    const composer = rows.nth(1).locator('.composer-outer-wrap');
    const editor = composer.locator('[contenteditable="true"]');
    await expect(composer).toBeVisible();
    await expect(editor).toBeFocused();
    await editor.pressSequentially('Reply from the test account.');
    await composer.locator('.btn-send').click();

    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    const [{ sent }] = sendTasks(configDir);
    expect(sent.draft.rthMsgId).toBe(`${olderId}@example.test`);
    expect(sent.draft.body).toContain(quotedText);
    expect(sent.draft.body).toContain('Reply from the test account.');

    // Hold completion at the intercepted send task until the pending row has been checked.
    const pending = mainWindow.locator('.message-header.pending .pending-spinner');
    await expect(pending).toHaveCSS('opacity', '1');
    await expect(rows).toHaveCount(3);
    await expect(rows.last().locator('.message-header.pending')).toBeVisible();

    const { body, ...draft } = sent.draft;
    const delivered = {
      ...draft,
      id: 'synthetic-delivered-reply',
      draft: false,
      object: 'message',
      v: 1,
      date: Math.floor(Date.now() / 1000),
      folders: { 'mail1-sent': 0 },
    };
    db.transaction(() => {
      db.prepare(
        `INSERT INTO Message
        (id, accountId, version, data, headerMessageId, subject, date, unread, starred, draft, threadId)
        VALUES (?, ?, 1, ?, ?, ?, ?, 0, 0, 0, ?)`
      ).run(
        delivered.id,
        delivered.aid,
        JSON.stringify(delivered),
        delivered.hMsgId,
        delivered.subject,
        delivered.date,
        delivered.threadId
      );
      db.prepare('INSERT INTO MessageBody VALUES (?, ?, ?)').run(
        delivered.id,
        body,
        delivered.date
      );
    })();
    await mainWindow.evaluate((delivered) => {
      const app = window as any;
      const { Message } = app.$m;
      const bridge = app.AppEnv.mailsyncBridge;
      bridge._onIncomingChangeRecord({
        type: 'persist',
        objectClass: Message.name,
        objects: [new Message(delivered)],
        objectsRawJSON: [delivered],
      });
    }, delivered);
    const sentReply = rows
      .last()
      .locator('article:not(.draft)')
      .frameLocator('iframe')
      .getByText('Reply from the test account.', { exact: true });
    await expect(sentReply).toBeVisible();
    await mainWindow.evaluate(() => {
      (window as any).heldReplySend.onSuccess();
    });

    const move = await waitForCapturedTask(mainWindow, (task) => task.__cls === 'ChangeFolderTask');
    expect(move).toMatchObject({ messageIds: [delivered.id], folder: { role: 'inbox' } });
    await expect(pending).toHaveCount(0);
    await expect(rows).toHaveCount(3);
    await expect(sentReply).toBeVisible();
  } finally {
    db.close();
    await closeApp(electronApp, configDir);
  }
});
