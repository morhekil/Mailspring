import { ElectronApplication, expect, Page, test } from '@playwright/test';
import { closeApp, closeComposerWindows, launchApp, openThread } from '../helpers';
import { markdownEditor, profile, setSource, waitForPopout } from '../markdown-helpers';
import type { DraftLookup, QueuedTask, SerializedDraft } from '../renderer-types';

interface ScheduledTask extends QueuedTask {
  constructor: { name: string; new (): { fromJSON(json: object): ScheduledTask } };
  headerMessageId?: string;
  modelHeaderMessageId?: string;
  draft?: { toJSON(): SerializedDraft };
  pluginId?: string;
  value?: { expiration?: number };
}

/**
 * Stands in for the sync engine. It applies tasks in order when `applyTasks` runs, streams each
 * saved draft back, and keeps send tasks instead of delivering them.
 */
async function installEngine(mainWindow: Page) {
  await mainWindow.evaluate(() => {
    const app = window as any;
    const { AccountStore, Actions, DatabaseStore, DraftStore, Message, TaskQueue } = app.$m;
    app.AppEnv.config.set('core.sending.undoSend', 0);
    const account = AccountStore.accounts()[0];
    app.AppEnv.mailsyncBridge.clients()[account.id] = {
      spawned: true,
      account,
      sendMessage() {},
      kill() {},
    };

    const rows = new Map<string, SerializedDraft>();
    let held: ScheduledTask[] = [];
    const applied = new Map<string, ScheduledTask>();
    app.sent = [];
    app.applyTasks = () => {
      for (const task of held.splice(0)) {
        const id = task.headerMessageId || task.modelHeaderMessageId;
        if (task.constructor.name === 'SendDraftTask') app.sent.push(task.toJSON());
        if (task.constructor.name === 'SyncbackDraftTask') {
          if (!id || !task.draft) throw new Error('Syncback task is missing its draft');
          rows.set(id, task.draft.toJSON());
        }
        if (task.constructor.name === 'SyncbackMetadataTask') {
          if (!id || !task.value) throw new Error('Metadata task is missing its draft or value');
          const expiration = task.value.expiration && new Date(task.value.expiration * 1000);
          const row = new Message({}).fromJSON(rows.get(id));
          row.directlyAttachMetadata(task.pluginId, { ...task.value, expiration });
          rows.set(id, row.toJSON());
        }
        const result = new task.constructor().fromJSON({
          ...task.toJSON(),
          status: 'remote',
          modelMetadataNewVersion: 1,
        });
        applied.set(task.id, result);
        if (id && rows.has(id)) emit('persist', id);
      }
      acknowledge();
    };
    // Resolves the waiters itself, because the app's own query of the empty Task table can
    // replace the tasks in a pending _onQueueChangedDebounced call.
    const acknowledge = () => {
      const waiting: { task: QueuedTask; resolve(task: ScheduledTask): void }[] =
        TaskQueue._waitingForLocal;
      TaskQueue._waitingForLocal = waiting.filter(({ task, resolve }) => {
        const result = applied.get(task.id);
        if (!result) return true;
        resolve(result);
        return false;
      });
    };
    const receive = (tasks: ScheduledTask | ScheduledTask[]) => {
      held = held.concat(tasks);
      if (!app.engineIsBusy) app.applyTasks();
    };
    Actions.queueTask.listen(receive);
    Actions.queueTasks.listen(receive);

    // Playwright runs skip this wait because they have no engine.
    TaskQueue.waitForPerformLocal = (task: QueuedTask) =>
      new Promise<ScheduledTask>((resolve) => {
        TaskQueue._waitingForLocal.push({ task, resolve });
        acknowledge();
      });

    const findBy = DatabaseStore.findBy.bind(DatabaseStore);
    DatabaseStore.findBy = (model: unknown, condition?: DraftLookup) => {
      const row =
        condition?.draft && condition.headerMessageId !== undefined
          ? rows.get(condition.headerMessageId)
          : undefined;
      if (model !== Message || !row) return findBy(model, condition);
      const found = Promise.resolve(new Message({}).fromJSON(row));
      return Object.assign(found, { include: () => found });
    };
    const emit = (type: 'persist' | 'metadata-expiration', id: string) => {
      const change = {
        type,
        objectClass: Message.name,
        objects: [new Message({}).fromJSON(rows.get(id))],
        objectsRawJSON: [rows.get(id)],
      };
      // Other stores would look for the draft in the seeded database, which does not have it.
      if (type === 'persist') DraftStore._onDataChanged(change);
      else DatabaseStore.trigger(change);
    };
    app.savedSchedule = () =>
      new Message({}).fromJSON([...rows.values()].pop()).metadataForPluginId('send-later');

    // Lets the saved schedule run out, as if its time had come, and reports it like the engine.
    app.expireSavedSchedule = () => {
      const saved = [...rows.entries()].pop();
      if (!saved) throw new Error('There is no saved draft to expire');
      const [id, json] = saved;
      const row = new Message({}).fromJSON(json);
      const schedule = row.metadataForPluginId('send-later');
      if (!schedule?.expiration || schedule.expiration > app.scheduledAt) return false;
      row.directlyAttachMetadata('send-later', {
        ...schedule,
        expiration: new Date(Date.now() - 2000),
      });
      rows.set(id, row.toJSON());
      emit('persist', id);
      emit('metadata-expiration', id);
      return true;
    };
  });
}

async function startReply(mainWindow: Page) {
  await openThread(mainWindow, 0);
  await mainWindow.keyboard.press('r');
  await expect(markdownEditor(mainWindow)).toBeFocused();
  await setSource(mainWindow, 'Scheduled reply');
  await installEngine(mainWindow);
}

async function popOutScheduledReply(electronApp: ElectronApplication, mainWindow: Page) {
  await startReply(mainWindow);
  await mainWindow.evaluate(async () => {
    const app = window as any;
    const session: any = Object.values(app.$m.DraftStore._draftSessions).pop();
    app.scheduledAt = new Date((Math.floor(Date.now() / 1000) + 30 * 60) * 1000);
    session.changes.addPluginMetadata('send-later', { expiration: app.scheduledAt });
    await session.changes.commit();
  });
  await mainWindow.locator('.show-popout').click();
  const composer = await waitForPopout(electronApp, mainWindow);
  await expect(composer.locator('.btn-send-later .at')).toBeVisible();
  return composer;
}

const sent = (mainWindow: Page) => mainWindow.evaluate(() => (window as any).sent.length);
const holdTasks = (mainWindow: Page) =>
  mainWindow.evaluate(() => void ((window as any).engineIsBusy = true));
const applyTasks = (mainWindow: Page) => mainWindow.evaluate(() => (window as any).applyTasks());
const expire = (mainWindow: Page) =>
  mainWindow.evaluate(() => (window as any).expireSavedSchedule());

for (const change of ['unscheduled', 'rescheduled']) {
  test(`a draft ${change} in a pop-out stays unsent when its old time passes before the change is saved`, async () => {
    const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
    try {
      const composer = await popOutScheduledReply(electronApp, mainWindow);
      await holdTasks(mainWindow);
      await composer.locator('.btn-send-later').click();
      const popover = composer.locator('.send-later-popover');
      if (change === 'unscheduled') await popover.getByText('Unschedule Send').click();
      else await popover.getByText('In 2 hours').click();

      // Well inside the 10 seconds that an idle composer waits before saving.
      await mainWindow.waitForTimeout(1000);
      expect(await expire(mainWindow)).toBe(true);
      for (let i = 0; i < 3; i++) {
        await mainWindow.waitForTimeout(500);
        await applyTasks(mainWindow);
      }
      expect(await sent(mainWindow)).toBe(0);
      const schedule = await mainWindow.evaluate(() => (window as any).savedSchedule().expiration);
      if (change === 'unscheduled') expect(schedule).toBe(null);
      else expect(Number(new Date(schedule))).toBeGreaterThan(Date.now() + 90 * 60 * 1000);
    } finally {
      await closeComposerWindows(electronApp);
      await closeApp(electronApp, configDir);
    }
  });
}

test('a scheduled draft open in a pop-out is sent once when its time comes', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    await popOutScheduledReply(electronApp, mainWindow);
    expect(await expire(mainWindow)).toBe(true);
    await expire(mainWindow);
    await expect.poll(() => sent(mainWindow)).toBe(1);
    await mainWindow.waitForTimeout(500);
    expect(await sent(mainWindow)).toBe(1);
    const body = await mainWindow.evaluate(() => (window as any).sent[0].draft.body);
    expect(body).toContain('Scheduled reply');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

for (const undo of [true, false]) {
  test(`Undo Send ${undo ? 'clicked while the engine is busy keeps the draft' : 'left alone sends once'}`, async () => {
    const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
    try {
      await startReply(mainWindow);
      await mainWindow.evaluate(() => {
        const app = window as any;
        app.AppEnv.config.set('core.sending.undoSend', 5000);
        app.scheduledAt = new Date(Date.now() + 60 * 1000);
      });
      // The undo-redo package loads a moment after launch and shows only later sends.
      const toast = mainWindow.locator('.undo-redo-toast');
      await toast.waitFor({ state: 'attached' });
      await markdownEditor(mainWindow).press('Meta+Enter');
      await expect(toast.getByText('Send now instead')).toBeVisible();
      await holdTasks(mainWindow);
      if (undo) await toast.getByText('Undo', { exact: true }).click();
      expect(await expire(mainWindow)).toBe(true);
      for (let i = 0; i < 3; i++) {
        await mainWindow.waitForTimeout(500);
        await applyTasks(mainWindow);
      }
      expect(await sent(mainWindow)).toBe(undo ? 0 : 1);
    } finally {
      await closeComposerWindows(electronApp);
      await closeApp(electronApp, configDir);
    }
  });
}
