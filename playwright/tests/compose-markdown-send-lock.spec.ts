import { expect, Page, test } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { closeApp, closeComposerWindows, launchApp, openThread } from '../helpers';
import {
  captureSends,
  deliverFile,
  draftFiles,
  keepScrolling,
  markdownEditor,
  paste,
  profile,
  sendTasks,
  sessionSource,
  setSource,
  waitForPopout,
} from '../markdown-helpers';
import type { DraftLookup, QueuedTask } from '../renderer-types';

interface SavedUndoDraft {
  headerMessageId: string;
  threadId: string;
  clone(): SavedUndoDraft;
  metadataForPluginId(id: string): { expiration?: Date; actionKey?: string } | undefined;
  directlyAttachMetadata(id: string, value: { expiration: Date }): void;
  toJSON(): Record<string, unknown>;
}

async function holdSendLookup(mainWindow: Page) {
  await mainWindow.evaluate(() => {
    const app = window as any;
    const { DatabaseStore, DraftStore, Message } = app.$m;
    app.AppEnv.reportError = () => {};
    const headerMessageId = Object.keys(DraftStore._draftSessions).pop();
    const findBy = DatabaseStore.findBy.bind(DatabaseStore);
    DatabaseStore.findBy = (model: unknown, condition?: DraftLookup) => {
      const query = findBy(model, condition);
      if (model !== Message || !condition?.draft || condition.headerMessageId !== headerMessageId) {
        return query;
      }
      return {
        include: async (attribute: unknown) => {
          await new Promise<void>((resolve, reject) => {
            app.releaseSendLookup = (fail?: boolean) => {
              delete app.releaseSendLookup;
              DatabaseStore.findBy = findBy;
              if (fail) reject(new Error('Synthetic draft lookup failure'));
              else resolve();
            };
          });
          return query.include(attribute);
        },
      };
    };
  });
}

test('ordinary Send locks typing and hides markers while the saved draft is loading', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    await captureSends(mainWindow);
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeFocused();
    await setSource(mainWindow, 'The **final** x');
    await editor.press('Meta+ArrowDown');
    await editor.press('ArrowLeft');
    await editor.press('ArrowLeft');
    await expect(editor.getByText('**').first()).toBeVisible();
    expect(await draftFiles(mainWindow)).toEqual([]);

    await holdSendLookup(mainWindow);

    await editor.press('Meta+Enter');
    await mainWindow.waitForFunction(() => Boolean((window as any).releaseSendLookup));
    expect(await editor.getAttribute('contenteditable')).toBe('false');
    await expect(mainWindow.locator('.btn-send .text')).toHaveText('Send', { timeout: 1000 });
    await expect(editor.getByText('**').first()).toBeHidden();
    await mainWindow.keyboard.type('late');
    await paste(editor, { 'text/plain': 'late' });
    expect(await sessionSource(mainWindow)).toBe('The **final** x');
    await expect(editor).toHaveText('The final x', { useInnerText: true });
    await expect(editor.getByText('**').first()).toBeHidden();
    expect(sendTasks(configDir)).toEqual([]);

    await mainWindow.evaluate(() => (window as any).releaseSendLookup());
    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    const [{ sent }] = sendTasks(configDir);
    expect(sent.draft.body).toContain('The <strong>final</strong> x');
    expect(sent.draft.files).toEqual([]);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('a locked draft refuses clicks and typing while it is scrolling', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    await captureSends(mainWindow);
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeFocused();
    const source = `**first**${'\n\nline'.repeat(60)}`;
    await setSource(mainWindow, source);
    await holdSendLookup(mainWindow);
    await editor.press('Meta+Enter');
    await mainWindow.waitForFunction(() => Boolean((window as any).releaseSendLookup));

    const first = editor.getByText('first');
    await first.scrollIntoViewIfNeeded();
    await keepScrolling(editor);
    const box = await first.boundingBox();
    if (!box) throw new Error('The first paragraph is not visible');
    const { x, y, width, height } = box;
    await mainWindow.mouse.click(x + width / 2, y + height / 2);
    await mainWindow.keyboard.type('late');
    await mainWindow.keyboard.press('Backspace');
    await paste(editor, { 'text/plain': 'late' });
    expect(await editor.evaluate((e: HTMLElement) => e.isContentEditable)).toBe(false);
    await expect(editor.getByText('**').first()).toBeHidden();
    expect(await sessionSource(mainWindow)).toBe(source);

    await mainWindow.evaluate(() => (window as any).releaseSendLookup());
    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('the attachment label clears before send preparation finishes and a lookup failure restores editing', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    const attachment = path.join(configDir, 'note.txt');
    fs.writeFileSync(attachment, 'Attachment fixture');
    await captureSends(mainWindow, attachment);
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeFocused();
    await setSource(mainWindow, 'Draft');
    await deliverFile(editor, 'drop', attachment);
    await mainWindow.waitForFunction(() => Boolean((window as any).releaseAttachment));
    await holdSendLookup(mainWindow);

    const sendLabel = mainWindow.locator('.btn-send .text');
    await editor.press('Meta+Enter');
    await expect(sendLabel).toHaveText('Attaching…');
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await mainWindow.evaluate(() => (window as any).releaseAttachment());
    await mainWindow.waitForFunction(() => Boolean((window as any).releaseSendLookup));
    await expect(sendLabel).toHaveText('Send');
    await expect(editor).toHaveAttribute('contenteditable', 'false');

    await mainWindow.evaluate(() => (window as any).releaseSendLookup(true));
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    expect(sendTasks(configDir)).toEqual([]);
    await setSource(mainWindow, 'Saved on retry');
    expect(await sessionSource(mainWindow)).toBe('Saved on retry');
    await editor.press('Meta+Enter');
    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    const [{ sent }] = sendTasks(configDir);
    expect(sent.draft.body).toContain('Saved on retry');
    expect(sent.draft.files.map((file) => file.filename)).toEqual(['note.txt']);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('Undo Send schedules only a prepared draft and an archive failure leaves one delivery queued', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    // The reply UI can mount before these packages register their send action and expiration listener.
    await mainWindow.waitForFunction(() => {
      const { packages } = (window as any).AppEnv;
      return packages.isPackageActive('send-and-archive') && packages.isPackageActive('send-later');
    });
    const delay = await mainWindow.evaluate(() =>
      (window as any).AppEnv.config.get('core.sending.undoSend')
    );
    expect(delay).toBe(5000);
    await captureSends(mainWindow);
    // Install the clock before any draft edits, which use performance.now() to track pending saves.
    const start = Math.floor(Date.now() / 1000) * 1000;
    await mainWindow.clock.setFixedTime(start);
    await mainWindow.evaluate((delay) => {
      const app = window as any;
      const {
        AccountStore,
        Actions,
        DatabaseStore,
        Message,
        SyncbackMetadataTask,
        TaskQueue,
        Thread,
      } = app.$m;
      app.AppEnv.config.set('core.sending.undoSend', delay);
      app.AppEnv.config.set('core.sending.defaultSendType', 'send-and-archive');
      app.undoSendSchedules = [];
      app.sendErrors = [];
      app.AppEnv.showErrorDialog = (message: unknown) => {
        if (typeof message === 'string') app.sendErrors.push(message);
      };
      let saved: SavedUndoDraft | undefined;
      const account = AccountStore.accounts()[0];
      app.AppEnv.mailsyncBridge.clients()[account.id] = {
        spawned: true,
        account,
        sendMessage() {},
        kill() {},
      };
      const findBy = DatabaseStore.findBy.bind(DatabaseStore);
      DatabaseStore.findBy = (model: unknown, condition?: DraftLookup) => {
        if (
          model === Message &&
          condition?.draft &&
          saved &&
          saved.headerMessageId === condition.headerMessageId
        ) {
          return Object.assign(Promise.resolve(saved.clone()), {
            include: async () => {
              if (!saved) throw new Error('Undo Send has no saved draft');
              return saved.clone();
            },
          });
        }
        return findBy(model, condition);
      };
      Actions.queueTask.listen((task: QueuedTask & {
        draft?: SavedUndoDraft;
        value?: { isUndoSend: boolean; expiration: number; actionKey: string };
      }) => {
        if (task.constructor.name === 'SyncbackDraftTask') {
          if (!task.draft) throw new Error('Syncback task has no draft');
          saved = task.draft.clone();
          const metadata = saved.metadataForPluginId('send-later');
          if (metadata?.expiration) {
            app.undoSendSchedules.push({
              expiration: Number(metadata.expiration),
              actionKey: metadata.actionKey,
            });
          }
        }
        if (task.constructor.name === 'SyncbackMetadataTask' && task.value?.isUndoSend) {
          if (!saved) throw new Error('Undo Send has no saved draft');
          const expiration = new Date(task.value.expiration * 1000);
          saved.directlyAttachMetadata('send-later', { ...task.value, expiration });
          app.undoSendSchedules.push({
            expiration: Number(expiration),
            actionKey: task.value.actionKey,
          });
          app.acknowledgeUndoSend = () => {
            const applied = new SyncbackMetadataTask().fromJSON({
              ...task.toJSON(),
              status: 'remote',
              modelMetadataNewVersion: 1,
            });
            TaskQueue._onQueueChangedDebounced([applied]);
          };
        }
      });
      app.expireUndoSend = () => {
        if (!saved) throw new Error('Undo Send has no saved draft');
        const modelify = DatabaseStore.modelify.bind(DatabaseStore);
        DatabaseStore.modelify = (model: unknown, ids: readonly unknown[], ...rest: unknown[]) => {
          if (model === Thread && ids.length === 1 && ids[0] === saved?.threadId) {
            return Promise.reject(new Error('Synthetic archive lookup failure'));
          }
          return modelify(model, ids, ...rest);
        };
        const change = {
          type: 'metadata-expiration',
          objectClass: Message.name,
          objects: [saved],
          objectsRawJSON: [saved.toJSON()],
        };
        DatabaseStore.trigger(change);
        DatabaseStore.trigger(change);
      };
    }, delay);

    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeFocused();
    await setSource(mainWindow, 'First attempt');
    await holdSendLookup(mainWindow);
    await editor.press('Meta+Enter');
    await mainWindow.waitForFunction(() => Boolean((window as any).releaseSendLookup));
    await mainWindow.evaluate(() => (window as any).releaseSendLookup(true));
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    const schedules = () => mainWindow.evaluate(() => (window as any).undoSendSchedules);
    expect(await schedules()).toEqual([]);

    await setSource(mainWindow, 'Retry **body**');
    expect(await sessionSource(mainWindow)).toBe('Retry **body**');
    await holdSendLookup(mainWindow);
    await editor.press('Meta+Enter');
    await mainWindow.waitForFunction(() => Boolean((window as any).releaseSendLookup));
    await mainWindow.clock.setFixedTime(start + 7000);
    expect(await schedules()).toEqual([]);
    await mainWindow.evaluate(() => (window as any).releaseSendLookup());
    await expect
      .poll(schedules)
      .toEqual([{ expiration: start + 12000, actionKey: 'send-and-archive' }]);
    expect(sendTasks(configDir)).toEqual([]);

    await mainWindow.clock.setFixedTime(start + 12000);
    await mainWindow.evaluate(() => (window as any).expireUndoSend());
    expect(sendTasks(configDir)).toEqual([]);
    await mainWindow.evaluate(() => (window as any).acknowledgeUndoSend());
    await expect
      .poll(() => mainWindow.evaluate(() => (window as any).sendErrors))
      .toEqual([
        'Sorry, this message could not be sent. Synthetic draft lookup failure',
        'The message was queued, but the conversation could not be archived.',
      ]);
    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    expect(sendTasks(configDir)[0].sent.draft.body).toContain('Retry <strong>body</strong>');
  } finally {
    await closeComposerWindows(electronApp);
    const electronProcess = electronApp.process();
    await closeApp(electronApp, configDir);
    expect(electronProcess.exitCode).toBe(0);
    expect(electronProcess.signalCode).toBeNull();
  }
});

test('a popout recovers from a disconnected schedule and closes only after local acknowledgement', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    await expect(markdownEditor(mainWindow)).toBeFocused();
    await setSource(mainWindow, 'Popout retry');
    await mainWindow.locator('.show-popout').click();
    const composer = await waitForPopout(electronApp, mainWindow);
    const editor = markdownEditor(composer);
    await expect(editor).toBeVisible();
    await captureSends(composer);
    await composer.evaluate(() => {
      const app = window as any;
      app.AppEnv.config.set('core.sending.undoSend', 5000);
      app.AppEnv.reportError = () => {};
      app.AppEnv.showErrorDialog = (message: string) => (app.scheduleError = message);
    });
    await editor.press('Meta+Enter');
    await expect
      .poll(() => composer.evaluate(() => (window as any).scheduleError))
      .toContain('The account is unavailable');
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    expect(await sessionSource(composer)).toBe('Popout retry');

    await mainWindow.evaluate(() => {
      const app = window as any;
      const { Actions, AccountStore } = app.$m;
      const account = AccountStore.accounts()[0];
      app.AppEnv.mailsyncBridge.clients()[account.id] = {
        spawned: true,
        account,
        sendMessage() {},
        kill() {},
      };
      Actions.queueTask.listen((task: QueuedTask, options?: { requireLocalAck?: boolean }) => {
        if (task.constructor.name === 'SyncbackMetadataTask' && options?.requireLocalAck) {
          app.popoutSchedule = task.toJSON();
        }
      });
    });

    await editor.press('Meta+Enter');
    const queued = () => mainWindow.evaluate(() => (window as any).popoutSchedule);
    await expect.poll(queued).toBeTruthy();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect(mainWindow.getByText('Send now instead')).toHaveCount(0);
    const local = await queued();
    const closed = composer.waitForEvent('close');
    await composer.evaluate((local) => {
      const { SyncbackMetadataTask, TaskQueue } = (window as any).$m;
      const applied = new SyncbackMetadataTask().fromJSON({
        ...local,
        status: 'remote',
        modelMetadataNewVersion: 1,
      });
      TaskQueue._onQueueChangedDebounced([applied]);
    }, local);
    await closed;
    await expect(mainWindow.getByText('Send now instead')).toBeVisible();
    expect(sendTasks(configDir)).toEqual([]);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
