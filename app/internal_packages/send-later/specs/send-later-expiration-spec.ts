import {
  AccountStore,
  Actions,
  Contact,
  DatabaseStore,
  DraftStore,
  Message,
  SendActionsStore,
  SyncbackDraftTask,
  SyncbackMetadataTask,
  Task,
  TaskQueue,
  UndoRedoStore,
} from 'mailspring-exports';
import MessageBodyProcessor from '../../../src/flux/stores/message-body-processor';
import { activate, deactivate } from '../lib/main';
import { PLUGIN_ID } from '../lib/send-later-constants';

const headerMessageId = 'scheduled-draft';
const past = () => new Date(Date.now() - 2000);
const future = () => new Date(Date.now() + 60 * 60 * 1000);

const settle = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve();
};

describe('Send Later expiration', () => {
  // The row the sync engine holds, and the action key of each message handed over for delivery.
  let saved: Message;
  let otherDraftWithSameHeader: Message;
  let deliveries: string[];

  // Mailsync applies queued tasks in order. While it is busy they wait in `heldTasks`.
  let engineIsBusy: boolean;
  let heldTasks: Task[];
  let queuedTasks: Task[];
  let localWaiters: { task: Task; resolve: (task: Task) => void }[];
  let unlisteners: (() => void)[];

  const receive = (tasks: Task | Task[]) => {
    queuedTasks = queuedTasks.concat(tasks);
    heldTasks = heldTasks.concat(tasks);
    if (!engineIsBusy) applyHeldTasks();
  };
  const applyHeldTasks = () => {
    const tasks = heldTasks;
    heldTasks = [];
    for (const task of tasks) {
      if (task instanceof SyncbackDraftTask) saved = task.draft.clone();
      if (task instanceof SyncbackMetadataTask) {
        const expiration = task.value.expiration && new Date(task.value.expiration * 1000);
        save({ ...task.value, expiration });
      }
      task.status = Task.Status.Remote;
    }
    const ready = localWaiters.filter(({ task }) => task.hasRunLocally());
    localWaiters = localWaiters.filter(({ task }) => !task.hasRunLocally());
    ready.forEach(({ task, resolve }) => resolve(task));
  };

  const emit = (type: string, message: Message) =>
    DatabaseStore.trigger({
      type,
      objectClass: Message.name,
      objects: [message.clone()],
      objectsRawJSON: [],
    });
  const saveWithoutDelta = (value: Record<string, unknown>) => {
    saved = saved.clone();
    saved.directlyAttachMetadata(PLUGIN_ID, value);
  };
  const save = (value: Record<string, unknown>) => {
    saveWithoutDelta(value);
    emit('persist', saved);
  };
  const schedule = () => saved.metadataForPluginId(PLUGIN_ID);

  // The engine reads the row up to 500 ms before the client receives the event, so the event
  // carries the row as it was at the time of this call.
  const snapshotEvent = () => {
    const read = saved;
    return () => emit('metadata-expiration', read);
  };

  beforeEach(() => {
    saved = new Message({
      id: 'draft-1',
      accountId: 'account-1',
      headerMessageId,
      draft: true,
      body: 'Hello',
      files: [],
      from: [new Contact({ email: 'sender@example.test' })],
    });
    save({ expiration: past(), actionKey: 'send-and-archive' });
    otherDraftWithSameHeader = null;
    deliveries = [];
    engineIsBusy = false;
    heldTasks = [];
    queuedTasks = [];
    localWaiters = [];

    spyOn(AppEnv, 'isMainWindow').andReturn(true);
    spyOn(AppEnv, 'isComposerWindow').andReturn(false);
    spyOn(AppEnv, 'showErrorDialog');
    spyOn(AppEnv, 'reportError');
    spyOn(AccountStore, 'accountForEmail').andReturn({ id: 'account-1' } as any);
    spyOn(MessageBodyProcessor, 'updateCacheForMessage').andReturn(Promise.resolve());
    spyOn(DatabaseStore, 'find').andCallFake((_model, id) =>
      Promise.resolve(saved?.id === id ? saved.clone() : null)
    );
    spyOn(DatabaseStore, 'findBy').andCallFake(() => {
      const row = Promise.resolve((otherDraftWithSameHeader || saved)?.clone());
      return Object.assign(row, { include: () => row }) as any;
    });
    spyOn(SendActionsStore, 'sendActionForKey').andCallFake(
      (key) => ({ performSendAction: () => deliveries.push(key) }) as any
    );
    spyOn(TaskQueue, 'waitForPerformLocal').andCallFake((task) =>
      task.hasRunLocally()
        ? Promise.resolve(task)
        : new Promise((resolve) => localWaiters.push({ task, resolve }))
    );
    activate();
    unlisteners = [Actions.queueTask.listen(receive), Actions.queueTasks.listen(receive)];
  });

  afterEach(() => {
    unlisteners.forEach((unlisten) => unlisten());
    deactivate();
    delete DraftStore._draftSessions[headerMessageId];
    DraftStore._draftsSending = {};
    DraftStore._draftsAwaitingAddsToSend.clear();
  });

  it('clears an expired schedule and delivers the draft with its send action', async () => {
    snapshotEvent()();
    await settle();
    expect(deliveries).toEqual(['send-and-archive']);
    expect(schedule().expiration).toBe(null);
  });

  it('keeps a draft whose send was undone after the event was read', async () => {
    const deliverEvent = snapshotEvent();
    save({ expiration: null, isUndoSend: true });
    deliverEvent();
    await settle();
    expect(deliveries).toEqual([]);
    expect(queuedTasks).toEqual([]);
  });

  it('keeps an undone draft whose open composer has not received the change yet', async () => {
    await DraftStore.sessionForClientId(headerMessageId);
    const deliverEvent = snapshotEvent();
    saveWithoutDelta({ expiration: null, isUndoSend: true });
    deliverEvent();
    await settle();
    expect(deliveries).toEqual([]);
  });

  it('keeps the new time of a draft that was rescheduled after the event was read', async () => {
    const deliverEvent = snapshotEvent();
    save({ expiration: future() });
    const rescheduled = schedule();
    deliverEvent();
    await settle();
    expect(deliveries).toEqual([]);
    expect(schedule()).toEqual(rescheduled);
  });

  it('delivers once when the event repeats before or after the first delivery', async () => {
    const deliverEvent = snapshotEvent();
    deliverEvent();
    deliverEvent();
    await settle();
    expect(deliveries).toEqual(['send-and-archive']);

    deliverEvent();
    await settle();
    expect(deliveries).toEqual(['send-and-archive']);
  });

  it('honours a cancellation in an open composer that has not been saved yet', async () => {
    const session = await DraftStore.sessionForClientId(headerMessageId);
    session.changes.addPluginMetadata(PLUGIN_ID, { expiration: null });
    snapshotEvent()();
    await settle();
    expect(deliveries).toEqual([]);
  });

  describe('while the engine has not applied queued changes', () => {
    it('keeps a draft whose send was undone', async () => {
      Actions.queueUndoOnlyTask(
        SyncbackMetadataTask.forSaving({
          model: saved,
          pluginId: PLUGIN_ID,
          value: schedule(),
          undoValue: { expiration: null, isUndoSend: true },
        })
      );
      engineIsBusy = true;
      UndoRedoStore.undo();
      await settle();
      expect(heldTasks).toHaveLength(1);

      const deliverEvent = snapshotEvent();
      deliverEvent();
      await settle();
      applyHeldTasks();
      deliverEvent();
      await settle();
      expect(deliveries).toEqual([]);
      expect(schedule()).toEqual({ expiration: null, isUndoSend: true });
    });

    it('delivers once after other changes to the draft are applied', async () => {
      engineIsBusy = true;
      const draft = saved.clone();
      draft.subject = 'Edited';
      Actions.queueTask(new SyncbackDraftTask({ draft }));
      const deliverEvent = snapshotEvent();
      deliverEvent();
      deliverEvent();
      await settle();

      engineIsBusy = false;
      applyHeldTasks();
      await settle();
      expect(deliveries).toEqual(['send-and-archive']);
      expect(saved.subject).toBe('Edited');
      expect(schedule().expiration).toBe(null);
    });

    it('still delivers when the engine restarts without the change', async () => {
      engineIsBusy = true;
      Actions.queueTask(new SyncbackDraftTask({ draft: saved.clone() }));
      heldTasks = [];
      engineIsBusy = false;
      snapshotEvent()();
      await settle();
      advanceClock(65 * 1000);
      await settle();
      expect(deliveries).toEqual(['send-and-archive']);
    });

    for (const choice of ['undo', 'unschedule', 'reschedule']) {
      it(`recovers a lost ${choice} after the engine restarts`, async () => {
        const deliverEvent = snapshotEvent();
        const expiration = choice === 'reschedule' ? future() : null;
        engineIsBusy = true;
        if (choice === 'undo') {
          Actions.queueUndoOnlyTask(
            SyncbackMetadataTask.forSaving({
              model: saved,
              pluginId: PLUGIN_ID,
              value: { ...schedule(), isUndoSend: true },
              undoValue: { expiration: null, isUndoSend: true },
            })
          );
          UndoRedoStore.undo();
        } else {
          const session = await DraftStore.sessionForClientId(headerMessageId);
          session.changes.addPluginMetadata(PLUGIN_ID, { expiration });
          Actions.queueTask(new SyncbackDraftTask({ draft: session.draft() }), {
            preserveSendSchedule: true,
          });
          session.teardown();
          delete DraftStore._draftSessions[headerMessageId];
        }
        await settle();
        expect(heldTasks).toHaveLength(1);
        heldTasks = [];

        deliverEvent();
        advanceClock(65 * 1000);
        await settle();
        expect(deliveries).toEqual([]);

        engineIsBusy = false;
        Actions.mailsyncProcessReady(saved.accountId, () => true);
        await settle();
        expect(Number(schedule().expiration)).toBe(Math.round(Number(expiration) / 1000) * 1000);
        expect(queuedTasks.slice(1).map((task) => task.constructor.name)).toEqual([
          'SyncbackMetadataTask',
        ]);
        deliverEvent();
        deliverEvent();
        await settle();
        expect(deliveries).toEqual([]);
      });
    }

    it('restores the schedule of the addressed draft when a second draft shares its header', async () => {
      engineIsBusy = true;
      Actions.queueTask(
        SyncbackMetadataTask.forSaving({
          model: saved,
          pluginId: PLUGIN_ID,
          value: { expiration: null, isUndoSend: true },
        })
      );
      heldTasks = [];
      otherDraftWithSameHeader = saved.clone();
      otherDraftWithSameHeader.id = 'another-draft';
      engineIsBusy = false;
      Actions.mailsyncProcessReady(saved.accountId, () => true);
      await settle();
      expect(schedule().expiration).toBe(null);
      expect(otherDraftWithSameHeader.metadataForPluginId(PLUGIN_ID).expiration).not.toBe(null);
    });

    it('lets another draft on the same account expire while a lost Undo is still pending', async () => {
      const otherDraft = saved.clone();
      otherDraft.id = 'other-scheduled-draft';
      otherDraft.headerMessageId = 'other-scheduled-header';
      engineIsBusy = true;
      Actions.queueTask(
        SyncbackMetadataTask.forSaving({
          model: otherDraft,
          pluginId: PLUGIN_ID,
          value: { expiration: null, isUndoSend: true },
        })
      );
      heldTasks = [];
      engineIsBusy = false;
      snapshotEvent()();
      await settle();
      advanceClock(65 * 1000);
      await settle();
      expect(deliveries).toEqual(['send-and-archive']);
    });
  });

  describe('when a schedule expires before DraftStore has confirmed it', () => {
    let confirmSchedule: () => void;
    let sending: Promise<void>;

    beforeEach(async () => {
      save({ expiration: null });
      spyOn(TaskQueue, 'queueAndWaitForLocal').andCallFake((task) => {
        Actions.queueTask(task);
        return new Promise((resolve) => {
          confirmSchedule = () => resolve({ ...task, modelMetadataNewVersion: 1 });
        });
      });
      spyOn(Actions, 'queueUndoOnlyTask');
      sending = DraftStore._onSendDraft(headerMessageId, { delay: 5000, actionKey: 'send' });
      await settle();
      expect(schedule().isUndoSend).toBe(true);
      save({ ...schedule(), expiration: past() });
    });

    it('delivers once after the confirmation, however often the event repeats', async () => {
      const deliverEvent = snapshotEvent();
      deliverEvent();
      deliverEvent();
      await settle();
      expect(deliveries).toEqual([]);
      expect(schedule().expiration).not.toBe(null);

      confirmSchedule();
      await sending;
      await settle();
      expect(deliveries).toEqual(['send']);

      deliverEvent();
      await settle();
      expect(deliveries).toEqual(['send']);
      expect(schedule().expiration).toBe(null);
    });

    it('keeps the draft if the send is undone before the confirmation', async () => {
      snapshotEvent()();
      await settle();
      save({ expiration: null, isUndoSend: true });
      confirmSchedule();
      await sending;
      await settle();
      expect(deliveries).toEqual([]);
    });
  });

  it('uses the send action of the current schedule', async () => {
    const deliverEvent = snapshotEvent();
    save({ expiration: past(), actionKey: 'send' });
    deliverEvent();
    await settle();
    expect(deliveries).toEqual(['send']);
  });

  it('uses the default send action when the schedule names none', async () => {
    save({ expiration: past() });
    snapshotEvent()();
    await settle();
    expect(deliveries).toEqual([SendActionsStore.DefaultSendActionKey]);
  });

  it("ignores the expiration of another plugin's metadata", async () => {
    save({ expiration: future() });
    saved.directlyAttachMetadata('send-reminders', { expiration: past() });
    const unchanged = schedule();
    snapshotEvent()();
    saved.draft = false;
    snapshotEvent()();
    await settle();
    expect(deliveries).toEqual([]);
    expect(schedule()).toEqual(unchanged);
  });

  it('ignores a draft that no longer exists', async () => {
    const deliverEvent = snapshotEvent();
    saved = null;
    deliverEvent();
    await settle();
    expect(deliveries).toEqual([]);
    expect(DraftStore._draftSessions[headerMessageId]).toBeUndefined();
  });

  it('clears the schedule of a message that has already been sent', async () => {
    saved.draft = false;
    snapshotEvent()();
    await settle();
    expect(deliveries).toEqual([]);
    expect(schedule()).toEqual({ expiration: null });
  });
});
