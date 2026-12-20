import { expect, Page, test } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'path';
import { closeApp, closeComposerWindows, launchApp, openThread } from '../helpers';

test('returning from a pop-out refreshes equivalent Markdown without overwriting unsaved text', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.evaluate(() =>
      (window as any).AppEnv.config.set('core.composing.markdown', true)
    );
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const inlineSource = mainWindow.getByRole('textbox', { name: 'Markdown source' });
    await inlineSource.fill('**draft**');
    await mainWindow.locator('.show-popout').click();

    let popout: Page;
    await expect
      .poll(async () => {
        for (const page of electronApp.windows()) {
          if (page !== mainWindow && (await page.locator('.composer-inner-wrap').count())) {
            popout = page;
            return true;
          }
        }
        return false;
      })
      .toBe(true);
    const source = '__draft__\n';
    const popoutSource = popout!.getByRole('textbox', { name: 'Markdown source' });
    await expect(popoutSource).toHaveValue('**draft**');
    await popoutSource.fill(source);
    const saved = await popout!.evaluate(async () => {
      const app = window as any;
      const { headerMessageId } = app.AppEnv.getWindowProps();
      const session = await app.$m.DraftStore.sessionForClientId(headerMessageId);
      await session.changes.commit();
      return session.draft().toJSON();
    });
    const closed = popout!.waitForEvent('close', { timeout: 10_000 });
    await popout!
      .evaluate(() => (window as any).AppEnv.close())
      .catch((error) => {
        if (!popout!.isClosed()) throw error;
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
    await expect(inlineSource).toHaveValue(source);

    const unsaved = '**draft**\n\n';
    await inlineSource.fill(unsaved);
    expect(await deliver()).toEqual({ previousBody: saved.body, source: unsaved });
    await expect(inlineSource).toHaveValue(unsaved);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
