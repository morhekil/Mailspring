import { ElectronApplication, expect, Page, test } from '@playwright/test';
import { closeApp, closeComposerWindows, findComposer, launchApp, openThread } from '../helpers';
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

type RestartCommandTask = QueuedTask &
  (
    | { pluginId?: undefined }
    | { pluginId: string; modelId: string; value: { expiration?: number | null } }
  );

test('a stopped Mailsync process settles committed and lost tasks and recovers Undo', async () => {
  test.skip(process.platform === 'win32', 'Requires POSIX process suspension');
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    const toast = mainWindow.locator('.undo-redo-toast');
    await toast.waitFor({ state: 'attached' });
    await mainWindow.evaluate(async () => {
      const app = window as any;
      const { AccountStore, Actions, TaskQueue } = app.$m;
      const bridge = app.AppEnv.mailsyncBridge;
      const account = AccountStore.accounts()[0];
      const { resourcePath } = app.AppEnv.getLoadSettings();
      const keyManager = require(`${resourcePath}/src/key-manager`).default;
      keyManager.insertAccountSecrets = async (input: { clone(): { settings: object } }) => {
        const account = input.clone();
        Object.assign(account.settings, {
          imap_allow_insecure_ssl: false,
          smtp_allow_insecure_ssl: false,
          imap_password: 'synthetic',
          smtp_password: 'synthetic',
        });
        return account;
      };
      const waitForPerformLocal = TaskQueue.waitForPerformLocal;
      TaskQueue.waitForPerformLocal = (task: QueuedTask) => {
        const playwright = process.env.PLAYWRIGHT;
        delete process.env.PLAYWRIGHT;
        try {
          return waitForPerformLocal(task);
        } finally {
          process.env.PLAYWRIGHT = playwright;
        }
      };
      const send = bridge.sendMessageToAccount.bind(bridge);
      app.sent = [];
      app.engineTrace = [];
      Actions.mailsyncProcessReady?.listen((id: string) =>
        app.engineTrace.push(['ready', id, bridge.clients()[id]._proc.pid])
      );
      bridge.sendMessageToAccount = (id: string, command: { task?: RestartCommandTask }) => {
        if (command.task?.constructor.name === 'SendDraftTask') {
          app.sent.push(command.task.toJSON());
          return;
        }
        if (command.task?.pluginId === 'send-later') {
          app.engineTrace.push([
            'schedule',
            bridge.clients()[id]._proc.pid,
            command.task.modelId,
            command.task.value.expiration,
          ]);
        }
        send(id, command);
        if (command.task?.pluginId === 'send-later' && command.task.value.expiration === null) {
          app.undoWritten ||= command.task.modelId;
          if (!app.undoOutcome) {
            app.undoOutcome = 'pending';
            TaskQueue.waitForPerformLocal(command.task).then(
              (task: { status: string }) => (app.undoOutcome = task.status),
              (error: Error & { code: string }) => (app.undoOutcome = error.code)
            );
          }
        }
      };
      const old = bridge.clients()[account.id];
      await bridge.forceRelaunchClient(account);
      old?.kill();
      await new Promise<void>((resolve, reject) => {
        const client = bridge.clients()[account.id];
        client.on('deltas', (lines: string[]) => {
          if (lines.some((line) => line.includes('"modelClass":"ProcessState"'))) resolve();
        });
        client.once('close', ({ error }: { error?: Error | null }) =>
          reject(error || new Error('Mailsync exited before startup'))
        );
      });
      app.AppEnv.config.set('core.sending.undoSend', 15000);
    });

    await mainWindow.locator('.item-compose').click();
    const composer = (await findComposer(electronApp))!;
    const recipient = composer.locator('.composer-participant-field.to-field input');
    await recipient.fill('recipient@example.test');
    await recipient.press('Comma');
    await composer.getByPlaceholder('Subject').fill('Restart verification');
    await setSource(composer, 'Undo during Mailsync restart');
    await composer.locator('.btn-send').click();
    await expect(toast.getByText('Send now instead')).toBeVisible();

    const oldPid = await mainWindow.evaluate(async () => {
      const app = window as any;
      const { AccountStore, Actions, DatabaseStore, Message, SyncbackMetadataTask, TaskQueue } =
        app.$m;
      const account = AccountStore.accounts()[0];
      const bridge = app.AppEnv.mailsyncBridge;
      const drafts = await DatabaseStore.findAll(Message, { accountId: account.id, draft: true });
      const draft = drafts.find(
        (message: { subject: string }) => message.subject === 'Restart verification'
      );
      const task = SyncbackMetadataTask.forSaving({
        model: draft,
        pluginId: 'test-acknowledgement',
        value: { saved: true },
      });
      const incoming = bridge._onIncomingMessages;
      bridge._onIncomingMessages = (lines: string[], unacknowledged?: Set<string>) =>
        incoming(
          lines.filter((line) => !line.includes(`"id":"${task.id}"`)),
          unacknowledged
        );
      app.committedTask = task.id;
      app.committedOutcome = 'pending';
      TaskQueue.waitForPerformLocal(task).then(
        (row: { modelMetadataNewVersion?: number }) =>
          (app.committedOutcome = row.modelMetadataNewVersion),
        (error: Error & { code: string }) => (app.committedOutcome = error.code)
      );
      Actions.queueTask(task);
      return bridge.clients()[account.id]._proc.pid;
    });
    await expect
      .poll(() =>
        mainWindow.evaluate(async () => {
          const app = window as any;
          const { DatabaseStore, Task } = app.$m;
          return (await DatabaseStore.find(Task, app.committedTask))?.modelMetadataNewVersion;
        })
      )
      .toBe(1);
    expect(await mainWindow.evaluate(() => (window as any).committedOutcome)).toBe('pending');

    await mainWindow.evaluate(() => {
      const app = window as any;
      const account = app.$m.AccountStore.accounts()[0];
      app.stoppedEngine = app.AppEnv.mailsyncBridge.clients()[account.id]._proc;
      app.stoppedEngine.kill('SIGSTOP');
      const { Actions, TaskQueue } = app.$m;
      const { resourcePath } = app.AppEnv.getLoadSettings();
      const { GetMessageRFC2822Task } = require(
        `${resourcePath}/src/flux/tasks/get-message-rfc2822-task`
      );
      const task = new GetMessageRFC2822Task({
        accountId: account.id,
        messageId: 'message-000001',
        filepath: require('path').join(app.AppEnv.getConfigDirPath(), 'lost-export.eml'),
      });
      app.remoteExport = { id: task.id, file: task.filepath, outcome: 'pending' };
      TaskQueue.waitForPerformRemote(task).then(
        (row: { status: string }) => (app.remoteExport.outcome = row.status),
        (error: Error & { code: string }) => (app.remoteExport.outcome = error.code)
      );
      Actions.queueTask(task);
    });
    await toast.getByText('Undo', { exact: true }).click();
    await expect
      .poll(async () => Boolean(await mainWindow.evaluate(() => (window as any).undoWritten)))
      .toBe(true);
    await mainWindow.evaluate(() => {
      const app = window as any;
      app.stoppedEngine.kill('SIGKILL');
      app.stoppedEngine = null;
    });
    await expect
      .poll(() =>
        mainWindow.evaluate((oldPid) => {
          const app = window as any;
          const pid =
            app.AppEnv.mailsyncBridge.clients()[app.$m.AccountStore.accounts()[0].id]?._proc?.pid;
          return Boolean(pid && pid !== oldPid);
        }, oldPid)
      )
      .toBe(true);
    await expect
      .poll(() =>
        mainWindow.evaluate(async () => {
          const app = window as any;
          const { DatabaseStore, Message } = app.$m;
          const draft = await DatabaseStore.find(Message, app.undoWritten);
          return draft?.metadataForPluginId('send-later')?.expiration;
        })
      )
      .toBe(null);
    await expect
      .poll(() => mainWindow.evaluate(() => (window as any).undoOutcome))
      .toBe('task-lost');
    await expect.poll(() => mainWindow.evaluate(() => (window as any).committedOutcome)).toBe(1);
    await expect
      .poll(() => mainWindow.evaluate(() => (window as any).remoteExport.outcome))
      .toBe('task-lost');
    expect(
      await mainWindow.evaluate(async () => {
        const app = window as any;
        const { DatabaseStore, Task } = app.$m;
        return {
          persisted: Boolean(await DatabaseStore.find(Task, app.remoteExport.id)),
          fileWritten: require('fs').existsSync(app.remoteExport.file),
        };
      })
    ).toEqual({ persisted: false, fileWritten: false });
    expect(await sent(mainWindow)).toBe(0);
  } finally {
    const trace = await mainWindow.evaluate(() => (window as any).engineTrace).catch(() => null);
    if (trace) {
      await test.info().attach('Mailsync restart trace', {
        body: JSON.stringify(trace),
        contentType: 'application/json',
      });
    }
    await mainWindow.evaluate(() => (window as any).stoppedEngine?.kill('SIGKILL')).catch(() => {});
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
