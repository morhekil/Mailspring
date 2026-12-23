import { expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'path';
import { closeApp, closeComposerWindows, launchApp, openThread } from '../helpers';
import { markdownEditor, sessionSource, setSource, waitForPopout } from '../markdown-helpers';

test('returning from a pop-out refreshes equivalent Markdown without overwriting unsaved text', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.evaluate(() =>
      (window as any).AppEnv.config.set('core.composing.markdown', true)
    );
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    await expect(markdownEditor(mainWindow)).toBeVisible();
    await setSource(mainWindow, '**draft**');
    await mainWindow.locator('.show-popout').click();

    const popout = await waitForPopout(electronApp, mainWindow);
    // Different Markdown with the same HTML as `**draft**`.
    const source = '__draft__';
    await expect(markdownEditor(popout)).toBeVisible();
    expect(await sessionSource(popout)).toBe('**draft**');
    await setSource(popout, source);
    const saved = await popout.evaluate(async () => {
      const app = window as any;
      const { headerMessageId } = app.AppEnv.getWindowProps();
      const session = await app.$m.DraftStore.sessionForClientId(headerMessageId);
      await session.changes.commit();
      return session.draft().toJSON();
    });
    const closed = popout.waitForEvent('close', { timeout: 10_000 });
    await popout
      .evaluate(() => (window as any).AppEnv.close())
      .catch((error) => {
        if (!popout.isClosed()) throw error;
      });
    await closed;

    // Persist the synthetic row so a thread refetch can find it after notification.
    const database = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
    try {
      const { body, ...row } = saved;
      database.transaction(() => {
        database
          .prepare(
            `INSERT INTO Message
          (id, accountId, version, data, headerMessageId, subject, date, unread, starred, draft, threadId)
          VALUES (?, ?, 1, ?, ?, ?, ?, 0, 0, 1, ?)`
          )
          .run(
            row.id,
            row.aid,
            JSON.stringify(row),
            row.hMsgId,
            row.subject,
            row.date,
            row.threadId
          );
        database.prepare('INSERT INTO MessageBody VALUES (?, ?, ?)').run(row.id, body, row.date);
      })();
    } finally {
      database.close();
    }

    // Deliver the synthetic saved row through the same store event Mailsync uses.
    const deliver = () =>
      mainWindow.evaluate(async (row) => {
        const { DatabaseStore, DraftStore, Message } = (window as any).$m;
        const session = await DraftStore.sessionForClientId(row.hMsgId);
        const previousBody = session.draft().body;
        DatabaseStore.trigger({
          type: 'persist',
          objectClass: Message.name,
          objects: [new Message({}).fromJSON(row)],
          objectsRawJSON: [row],
        });
        return { previousBody, source: session.markdownSource };
      }, saved);
    expect(await deliver()).toEqual({ previousBody: saved.body, source });
    const inline = markdownEditor(mainWindow);
    await expect(inline).toContainText('__draft__');

    // Undo must not bring back the text from before the refresh.
    await inline.focus();
    await inline.press('Meta+z');
    expect(await sessionSource(mainWindow)).toBe(source);

    const unsaved = '**draft**';
    await setSource(mainWindow, unsaved);
    expect(await deliver()).toEqual({ previousBody: saved.body, source: unsaved });
    expect(await sessionSource(mainWindow)).toBe(unsaved);
    await expect(inline).toContainText('**draft**');
  } finally {
    await closeComposerWindows(electronApp);
    await test.step(
      'quit normally after the composer handoff',
      async () => {
        const applicationProcess = electronApp.process();
        await closeApp(electronApp, configDir);
        expect(applicationProcess.exitCode).toBe(0);
        expect(applicationProcess.signalCode).toBeNull();
      },
      { timeout: 20_000 }
    );
  }
});
