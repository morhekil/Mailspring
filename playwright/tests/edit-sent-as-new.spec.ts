import { expect, test } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import type { Menu } from 'electron';
import { clickSidebarFolder, closeApp, launchApp, prepareTestConfigDir, threads } from '../helpers';

test('Edit as New opens an independent draft that can be discarded or sent', async () => {
  const configDir = prepareTestConfigDir();
  const id = 'message-000008';
  const subject = 'Test conversation thread-000008';
  const sender = { name: 'Test Account 1', email: 'account1@example.test' };
  const to = [{ name: 'Recipient', email: 'recipient@example.test' }];
  const cc = [{ name: 'Copy', email: 'copy@example.test' }];
  const bcc = [{ name: 'Blind Copy', email: 'blind@example.test' }];
  const bytes = 'Original attachment contents';
  const file = {
    id: 'aabbfixture',
    filename: 'notes.txt',
    size: bytes.length,
    contentType: 'text/plain',
    messageId: id,
    aid: 'mail1',
  };
  const originalPath = path.join(configDir, 'files', 'aa', 'bb', file.id, file.filename);
  fs.mkdirSync(path.dirname(originalPath), { recursive: true });
  fs.writeFileSync(originalPath, bytes);

  const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
  const source = db.prepare('SELECT data FROM Message WHERE id = ?').pluck();
  const sourceBody = db.prepare('SELECT value FROM MessageBody WHERE id = ?').pluck();
  const originalBody = sourceBody.get(id);
  const original = JSON.stringify({
    ...JSON.parse(source.get(id) as string),
    from: [sender],
    to,
    cc,
    bcc,
    files: [file],
  });
  db.prepare('UPDATE Message SET data = ? WHERE id = ?').run(original, id);

  let electronApp: Awaited<ReturnType<typeof launchApp>>['electronApp'] | undefined;
  try {
    const { electronApp: app, mainWindow } = await launchApp(configDir);
    electronApp = app;
    // Capture the real Electron menu in the main process without opening an OS popup.
    await electronApp.evaluate(({ Menu }) => {
      Menu.prototype.popup = function () {
        (globalThis as any).editAsNewMenu = this;
      };
    });
    await mainWindow.evaluate(() => {
      (window as any).AppEnv.config.set('core.composing.markdown', true);
    });

    await clickSidebarFolder(mainWindow, 'Inbox');
    await threads(mainWindow).filter({ hasText: 'Test conversation thread-000001' }).click();
    const more = mainWindow.locator('.message-actions-ellipsis');
    await more.click();
    expect(
      await electronApp.evaluate(() => {
        const menu: Menu = (globalThis as any).editAsNewMenu;
        return menu.items.map((item) => item.label);
      })
    ).not.toContain('Edit as New');

    await clickSidebarFolder(mainWindow, 'Sent');
    await threads(mainWindow).filter({ hasText: subject }).click();
    const openCopy = async () => {
      await mainWindow.getByRole('button', { name: 'More message actions' }).press('Enter');
      const labels = await app.evaluate(() => {
        const menu: Menu = (globalThis as any).editAsNewMenu;
        return menu.items.map((item) => item.label);
      });
      expect(labels).toContain('Edit as New');
      await app.evaluate(({ BrowserWindow }) => {
        const menu: Menu = (globalThis as any).editAsNewMenu;
        const item = menu.items.find((entry) => entry.label === 'Edit as New')!;
        item.click({}, BrowserWindow.getAllWindows()[0], {});
      });
      const composer = () =>
        app.windows().find((page) => /windowType%22%3A%22composer/.test(page.url()));
      await expect.poll(composer).toBeTruthy();
      return composer()!;
    };

    const composer = await openCopy();
    await expect(composer.locator('.composer-subject input')).toHaveValue(subject);
    await expect(
      composer.locator('.composer-participant-field').filter({ hasText: sender.email })
    ).toBeVisible();
    await expect(composer.getByText('Recipient', { exact: true })).toBeVisible();
    await expect(composer.getByText('Copy', { exact: true })).toBeVisible();
    await expect(composer.getByText('Blind Copy', { exact: true })).toBeVisible();
    await expect(composer.getByText(file.filename, { exact: true })).toBeVisible();
    await expect(composer.locator('.RichEditor-root')).toContainText(
      'The synthetic message is ready'
    );
    await expect(composer.locator('.RichEditor-root')).not.toContainText('Sent from Mailspring');

    const firstCopy = await composer.evaluate(async () => {
      const { AttachmentStore, DraftStore } = (window as any).$m;
      const { headerMessageId } = (window as any).AppEnv.getLoadSettings().windowProps;
      const session = await DraftStore.sessionForClientId(headerMessageId);
      return { headerMessageId, filePath: AttachmentStore.pathForFile(session.draft().files[0]) };
    });
    expect(firstCopy.filePath).not.toBe(originalPath);
    expect(fs.readFileSync(firstCopy.filePath, 'utf8')).toBe(bytes);
    await composer.locator('.btn-trash').click();
    await expect.poll(() => fs.existsSync(firstCopy.filePath)).toBe(false);
    await expect.poll(() => composer.isClosed()).toBe(true);
    expect(source.get(id)).toBe(original);
    expect(sourceBody.get(id)).toBe(originalBody);
    expect(fs.readFileSync(originalPath, 'utf8')).toBe(bytes);

    const composerToSend = await openCopy();
    const taskPath = path.join(configDir, 'edit-as-new-send.json');
    await composerToSend.evaluate((capturePath) => {
      const app = window as any;
      const { Actions, DatabaseStore, Message } = app.$m;
      const { headerMessageId } = app.AppEnv.getLoadSettings().windowProps;
      app.AppEnv.config.set('core.sending.undoSend', 0);
      let saved: Record<string, unknown> | undefined;
      // Playwright suppresses sync. Replay the draft's save at the lookup before Send.
      Actions.queueTask.listen((task: any) => {
        if (task.headerMessageId !== headerMessageId) return;
        if (task.constructor.name === 'SyncbackDraftTask') saved = task.draft.toJSON();
        if (task.constructor.name === 'SendDraftTask') {
          require('fs').writeFileSync(capturePath, JSON.stringify(task.toJSON()));
          Actions.draftDeliverySucceeded({ headerMessageId, files: task.draft.files });
        }
      });
      const findBy = DatabaseStore.findBy.bind(DatabaseStore);
      DatabaseStore.findBy = (
        model: unknown,
        filter: { draft?: boolean; headerMessageId?: string }
      ) => {
        if (
          model === Message &&
          filter?.draft &&
          filter.headerMessageId === headerMessageId &&
          saved
        ) {
          return { include: async () => new Message({}).fromJSON(saved) };
        }
        return findBy(model, filter);
      };
    }, taskPath);
    await composerToSend.locator('.composer-subject input').fill('Edited subject');
    const editor = composerToSend.locator('.RichEditor-root [contenteditable="true"]');
    await editor.press('Home');
    await composerToSend.keyboard.insertText('Updated copy. ');
    await expect(editor).toContainText('Updated copy.');
    await composerToSend.locator('.btn-send').click();
    await expect.poll(() => fs.existsSync(taskPath)).toBe(true);
    const { draft } = JSON.parse(fs.readFileSync(taskPath, 'utf8'));
    expect(draft).toMatchObject({ subject: 'Edited subject', from: [sender], to, cc, bcc });
    expect(draft.body).toContain('The synthetic message is ready');
    expect(draft.body).toContain('Updated copy.');
    expect(draft.hMsgId).not.toBe(firstCopy.headerMessageId);
    expect(draft.hMsgId).not.toBe(`${id}@example.test`);
    expect(draft.threadId).toBeFalsy();
    expect(draft.files[0]).toMatchObject({ filename: file.filename, size: file.size });
    expect(draft.files[0].id).not.toBe(file.id);
    expect(source.get(id)).toBe(original);
    expect(sourceBody.get(id)).toBe(originalBody);
    expect(fs.readFileSync(originalPath, 'utf8')).toBe(bytes);
  } finally {
    db.close();
    if (electronApp) await closeApp(electronApp, configDir);
    else fs.rmSync(configDir, { recursive: true, force: true });
  }
});
