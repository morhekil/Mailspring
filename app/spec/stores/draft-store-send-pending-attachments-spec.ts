import {
  Actions,
  Message,
  DraftStore,
  AttachmentStore,
  DatabaseStore,
  File,
  SendDraftTask,
  SyncbackMetadataTask,
  TaskQueue,
} from 'mailspring-exports';
import { SendActionsStore } from '../../src/flux/stores/send-actions-store';
import MessageBodyProcessor from '../../src/flux/stores/message-body-processor';
import MailsyncBridge from '../../src/flux/mailsync-bridge';
import { sendActions as sendAndArchiveActions } from '../../internal_packages/send-and-archive/lib/send-and-archive-extension';

const flushPromises = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe('DraftStore._onSendDraft with attachments still being added', () => {
  const headerMessageId = 'pending-attachment-draft';
  let draft: Message;
  let session: any;
  let addsSettled: (outcome: 'attached' | 'failed' | 'timed-out') => void;
  let performSendAction: jasmine.Spy;
  let queueUndoOnlyTask: jasmine.Spy;

  beforeEach(() => {
    draft = new Message({
      id: 'draft-1',
      accountId: 'account-1',
      headerMessageId,
      draft: true,
      body: 'Hello',
      files: [],
    });
    session = {
      headerMessageId,
      prepare: () => Promise.resolve(session),
      teardown: jasmine.createSpy('teardown'),
      draft: () => draft,
      applyMountedEditorValue: jasmine.createSpy('applyMountedEditorValue'),
      ensureCorrectAccount: () => Promise.resolve(),
      changes: {
        add: jasmine.createSpy('add'),
        addPluginMetadata: jasmine.createSpy('addPluginMetadata'),
        dirtyFields: () => [],
        commit: jasmine.createSpy('commit').andReturn(Promise.resolve()),
      },
    };
    DraftStore._draftSessions[headerMessageId] = session;
    DraftStore._draftsSending = {};

    spyOn(AttachmentStore, 'hasPendingAdds').andReturn(true);
    spyOn(AttachmentStore, 'waitForPendingAdds').andCallFake(
      () => new Promise((resolve) => (addsSettled = resolve))
    );
    performSendAction = jasmine.createSpy('performSendAction');
    spyOn(SendActionsStore, 'sendActionForKey').andReturn({ performSendAction } as any);
    spyOn(AppEnv.config, 'get').andReturn(0);
    spyOn(AppEnv, 'isComposerWindow').andReturn(false);
    spyOn(DatabaseStore, 'findBy').andReturn({ include: () => Promise.resolve(draft) } as any);
    spyOn(MessageBodyProcessor, 'updateCacheForMessage').andReturn(Promise.resolve());
    spyOn(DraftStore, 'trigger');
    queueUndoOnlyTask = spyOn(Actions, 'queueUndoOnlyTask');
    spyOn(TaskQueue, 'queueAndWaitForLocal').andCallFake(async (task) => {
      Actions.queueTask(task);
      return { ...task, modelMetadataNewVersion: 1 };
    });
  });

  describe('with Undo Send enabled', () => {
    let scheduled: { expiration: Date; actionKey: string }[];
    let queueTask: jasmine.Spy;

    beforeEach(() => {
      (AttachmentStore.hasPendingAdds as jasmine.Spy).andReturn(false);
      (AppEnv.config.get as jasmine.Spy).andReturn(5000);
      scheduled = [];
      session.changes.addPluginMetadata.andCallFake((pluginId, value) => {
        draft.directlyAttachMetadata(pluginId, value);
      });
      session.changes.commit.andCallFake(async () => {
        const metadata = draft.metadataForPluginId('send-later');
        if (metadata?.expiration) {
          scheduled.push({ expiration: metadata.expiration, actionKey: metadata.actionKey });
        }
      });
      queueTask = spyOn(Actions, 'queueTask').andCallFake((task) => {
        if (task instanceof SyncbackMetadataTask && task.value.expiration) {
          scheduled.push({
            expiration: new Date(task.value.expiration * 1000),
            actionKey: task.value.actionKey,
          });
        }
      });
      spyOn(AppEnv, 'showErrorDialog');
      spyOn(AppEnv, 'reportError');
    });

    it('leaves the draft unscheduled if preparation fails and only schedules a successful retry', async () => {
      (DatabaseStore.findBy as jasmine.Spy).andReturn({
        include: () => Promise.reject(new Error('Lookup failed')),
      });
      await DraftStore._onSendDraft(headerMessageId);

      expect(scheduled).toEqual([]);
      expect(DraftStore.isSendingDraft(headerMessageId)).toBe(false);
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
      expect(session.teardown).not.toHaveBeenCalled();
      expect(performSendAction).not.toHaveBeenCalled();

      (DatabaseStore.findBy as jasmine.Spy).andReturn({ include: () => Promise.resolve(draft) });
      await DraftStore._onSendDraft(headerMessageId);
      expect(scheduled).toHaveLength(1);
    });

    it('keeps a popout locked and open until the local schedule is acknowledged', async () => {
      (AppEnv.isComposerWindow as jasmine.Spy).andReturn(true);
      spyOn(AppEnv, 'close');
      let acknowledge: (result: { modelMetadataNewVersion: number }) => void;
      (TaskQueue.queueAndWaitForLocal as jasmine.Spy).andReturn(
        new Promise((resolve) => (acknowledge = resolve))
      );

      const sending = DraftStore._onSendDraft(headerMessageId);
      let released = false;
      const preparation = DraftStore.waitForSendPreparation(headerMessageId).then(() => {
        expect(session.teardown).toHaveBeenCalled();
        expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
        released = true;
      });
      await flushPromises();
      expect(AppEnv.close).not.toHaveBeenCalled();
      expect(session.teardown).not.toHaveBeenCalled();
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(true);
      expect(Actions.queueUndoOnlyTask).not.toHaveBeenCalled();
      expect(released).toBe(false);

      acknowledge({ modelMetadataNewVersion: 1 });
      await sending;
      await preparation;
      expect(AppEnv.close).toHaveBeenCalled();
      expect(Actions.queueUndoOnlyTask).toHaveBeenCalled();
    });

    it('keeps an editable draft when the task acknowledges without finding a model', async () => {
      (AppEnv.isComposerWindow as jasmine.Spy).andReturn(true);
      spyOn(AppEnv, 'close');
      (TaskQueue.queueAndWaitForLocal as jasmine.Spy).andCallFake(async () => ({
        status: 'remote',
      }));

      await DraftStore._onSendDraft(headerMessageId);

      expect(AppEnv.close).not.toHaveBeenCalled();
      expect(session.teardown).not.toHaveBeenCalled();
      expect(DraftStore.isSendingDraft(headerMessageId)).toBe(false);
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
      expect(AppEnv.showErrorDialog).toHaveBeenCalled();
      expect(performSendAction).not.toHaveBeenCalled();
      expect(Actions.queueUndoOnlyTask).not.toHaveBeenCalled();
    });

    it('keeps an editable draft when the bridge has no running client', async () => {
      (AppEnv.isComposerWindow as jasmine.Spy).andReturn(true);
      spyOn(AppEnv, 'close');
      const bridge = new MailsyncBridge();
      (TaskQueue.queueAndWaitForLocal as jasmine.Spy).andCallThrough();
      queueTask.andCallFake(bridge._onQueueTask.bind(bridge));

      await DraftStore._onSendDraft(headerMessageId);

      expect(AppEnv.close).not.toHaveBeenCalled();
      expect(session.teardown).not.toHaveBeenCalled();
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
      expect(AppEnv.showErrorDialog).toHaveBeenCalled();
      const [refused] = queueTask.argsForCall[0];
      expect(TaskQueue._waitingForLocal.some(({ task }) => task.id === refused.id)).toBe(false);
    });

    it('holds the full Undo Send window until preparation finishes and delivers once on expiry', async () => {
      const start = 1800000000000;
      const now = spyOn(Date, 'now').andReturn(start);
      let finishCache: () => void;
      const pendingCache = new Promise<void>((resolve) => (finishCache = resolve));
      (MessageBodyProcessor.updateCacheForMessage as jasmine.Spy).andReturn(pendingCache);
      const sending = DraftStore._onSendDraft(headerMessageId, { actionKey: 'send-and-archive' });
      await flushPromises();
      expect(MessageBodyProcessor.updateCacheForMessage).toHaveBeenCalled();
      expect(scheduled).toEqual([]);

      let expired = false;
      const expire = async () => {
        const schedule = scheduled[0];
        if (expired || !schedule || Number(schedule.expiration) > Date.now()) return;
        expired = true;
        draft.directlyAttachMetadata('send-later', { expiration: null });
        await DraftStore._onSendDraft(headerMessageId, { delay: 0, actionKey: schedule.actionKey });
      };
      now.andReturn(start + 7000);
      await expire();
      finishCache();
      await sending;
      expect(scheduled).toEqual([
        { expiration: new Date(start + 12000), actionKey: 'send-and-archive' },
      ]);
      expect(performSendAction).not.toHaveBeenCalled();

      // The sync engine emits each deadline once. The freshly loaded session belongs to that send.
      DraftStore._draftSessions[headerMessageId] = session;
      now.andReturn(start + 12000);
      await expire();
      expect(performSendAction.callCount).toBe(1);
      expect(SendActionsStore.sendActionForKey).toHaveBeenCalledWith('send-and-archive');
    });
  });

  it('keeps the send queued and reports an archive failure separately', async () => {
    (AttachmentStore.hasPendingAdds as jasmine.Spy).andReturn(false);
    (SendActionsStore.sendActionForKey as jasmine.Spy).andReturn(sendAndArchiveActions()[0]);
    draft.threadId = 'thread-1';
    const failure = new Error('Thread lookup failed');
    spyOn(DatabaseStore, 'modelify').andReturn(Promise.reject(failure));
    spyOn(AppEnv, 'showErrorDialog');
    spyOn(AppEnv, 'reportError');
    const queueTask = spyOn(Actions, 'queueTask');
    (TaskQueue.queueAndWaitForLocal as jasmine.Spy).andCallThrough();

    const sending = DraftStore._onSendDraft(headerMessageId, { actionKey: 'send-and-archive' });
    await flushPromises();
    expect(DatabaseStore.modelify).not.toHaveBeenCalled();
    expect(AppEnv.showErrorDialog).not.toHaveBeenCalled();
    const [task] = queueTask.argsForCall[0] as [SendDraftTask];
    Actions.taskLocalResult(task.accountId, task.id, task);
    await sending;

    expect(queueTask.callCount).toBe(1);
    expect(queueTask.argsForCall[0][0] instanceof SendDraftTask).toBe(true);
    expect(DraftStore.isSendingDraft(headerMessageId)).toBe(true);
    expect(DraftStore._draftSessions[headerMessageId]).toBeUndefined();
    expect(AppEnv.showErrorDialog).toHaveBeenCalledWith(
      'The message was queued, but the conversation could not be archived.'
    );
    expect(AppEnv.reportError).toHaveBeenCalledWith(failure, { headerMessageId });
  });

  afterEach(() => {
    delete DraftStore._draftSessions[headerMessageId];
    DraftStore._draftsSending = {};
    DraftStore._draftsAwaitingAddsToSend.clear();
  });

  it('commits and sends only after the adds settle', async () => {
    const sending = DraftStore._onSendDraft(headerMessageId);
    await flushPromises();

    expect(AttachmentStore.waitForPendingAdds).toHaveBeenCalledWith(headerMessageId, 20000);
    expect(session.changes.commit).not.toHaveBeenCalled();
    expect(performSendAction).not.toHaveBeenCalled();

    addsSettled('attached');
    await sending;
    expect(session.applyMountedEditorValue).toHaveBeenCalled();
    expect(session.changes.commit).toHaveBeenCalled();
    expect(performSendAction).toHaveBeenCalledWith({ draft });
  });

  describe('when there are no attachments to wait for', () => {
    beforeEach(() => {
      (AttachmentStore.hasPendingAdds as jasmine.Spy).andReturn(false);
    });

    for (const [code, message] of [
      [
        'task-lost',
        'This message was not sent. Your draft is still available. Try sending it again.',
      ],
      [
        'task-unconfirmed',
        'Delivery could not be confirmed. Your draft is still available. Check Sent before trying again.',
      ],
    ]) {
      for (const [actionKey, action] of [
        ['send', SendActionsStore.DefaultSendAction],
        ['send-and-archive', sendAndArchiveActions()[0]],
      ] as const) {
        it(`keeps the draft open when ${actionKey} reports ${code}`, async () => {
          (SendActionsStore.sendActionForKey as jasmine.Spy).andReturn(action);
          (TaskQueue.queueAndWaitForLocal as jasmine.Spy).andCallThrough();
          (AppEnv.isComposerWindow as jasmine.Spy).andReturn(true);
          const attachment = new File({ id: 'test-attachment', filename: 'note.txt' });
          draft.files = [attachment];
          draft.threadId = 'thread-1';
          const queue = spyOn(Actions, 'queueTask');
          spyOn(Actions, 'queueTasks');
          spyOn(DatabaseStore, 'modelify').andReturn(Promise.resolve([]));
          spyOn(AppEnv, 'showErrorDialog');
          spyOn(AppEnv, 'reportError');
          spyOn(AppEnv, 'close');
          const removeFiles = spyOn(AttachmentStore, 'deleteFilesOwnedByDraft');

          const sending = DraftStore._onSendDraft(headerMessageId, { actionKey });
          await flushPromises();
          const [task] = queue.argsForCall[0] as [SendDraftTask];
          expect(task.draft.files[0].id).toBe(attachment.id);
          expect(DraftStore.isSendingDraft(headerMessageId)).toBe(true);

          Actions.taskLocalResult(task.accountId, task.id, code);
          await sending;

          expect(AppEnv.showErrorDialog).toHaveBeenCalledWith(message);
          expect(DraftStore.isSendingDraft(headerMessageId)).toBe(false);
          expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
          expect(DraftStore._draftSessions[headerMessageId]).toBe(session);
          expect(AppEnv.close).not.toHaveBeenCalled();
          expect(removeFiles).not.toHaveBeenCalled();
          expect(draft.files).toEqual([attachment]);
          expect(queue.callCount).toBe(1);
          expect(DatabaseStore.modelify).not.toHaveBeenCalled();
          expect(Actions.queueTasks).not.toHaveBeenCalled();
        });
      }
    }

    it('publishes the editor lock immediately and the sending state after the body is ready', async () => {
      let finishLookup: (draft: Message) => void;
      const lookup = new Promise<Message>((resolve) => (finishLookup = resolve));
      (DatabaseStore.findBy as jasmine.Spy).andReturn({ include: () => lookup });
      const states: { locked: boolean; sending: boolean }[] = [];
      (DraftStore.trigger as jasmine.Spy).andCallFake(() => {
        const sending = DraftStore.isSendingDraft(headerMessageId);
        states.push({
          locked: DraftStore.isAwaitingAddsToSend(headerMessageId) || sending,
          sending,
        });
      });

      const sending = DraftStore._onSendDraft(headerMessageId);
      expect(states).toEqual([{ locked: true, sending: false }]);
      await flushPromises();
      expect(DatabaseStore.findBy).toHaveBeenCalled();
      expect(states).toHaveLength(1);
      expect(AttachmentStore.waitForPendingAdds).not.toHaveBeenCalled();
      expect(performSendAction).not.toHaveBeenCalled();

      const duplicate = DraftStore._onSendDraft(headerMessageId);
      await flushPromises();
      expect((DatabaseStore.findBy as jasmine.Spy).callCount).toBe(1);

      finishLookup(draft);
      await Promise.all([sending, duplicate]);
      expect(states).toEqual([
        { locked: true, sending: false },
        { locked: true, sending: true },
      ]);
      expect(performSendAction).toHaveBeenCalledWith({ draft });
    });

    it('unlocks the same session and lets Send retry when the saved draft lookup fails', async () => {
      const error = new Error('Could not load the saved draft');
      (DatabaseStore.findBy as jasmine.Spy).andReturn({ include: () => Promise.reject(error) });
      spyOn(AppEnv, 'showErrorDialog');
      spyOn(AppEnv, 'reportError');

      await DraftStore._onSendDraft(headerMessageId);
      expect(DraftStore.isSendingDraft(headerMessageId)).toBe(false);
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
      expect(DraftStore._draftSessions[headerMessageId]).toBe(session);
      expect(session.teardown).not.toHaveBeenCalled();
      expect(AppEnv.showErrorDialog).toHaveBeenCalled();
      expect(performSendAction).not.toHaveBeenCalled();

      (DatabaseStore.findBy as jasmine.Spy).andReturn({ include: () => Promise.resolve(draft) });
      await DraftStore._onSendDraft(headerMessageId);
      expect(performSendAction.callCount).toBe(1);
    });
  });

  // The composer goes read-only and shows Send as busy while the draft is awaiting its adds.
  it('triggers when the wait starts and when it ends without sending', async () => {
    const sending = DraftStore._onSendDraft(headerMessageId);
    expect(DraftStore.trigger).toHaveBeenCalledWith({ headerMessageId });
    expect((DraftStore.trigger as jasmine.Spy).callCount).toBe(1);

    addsSettled('failed');
    await sending;
    expect((DraftStore.trigger as jasmine.Spy).callCount).toBe(2);
  });

  describe('when an add is still running after 20 seconds', () => {
    beforeEach(() => {
      (AttachmentStore.waitForPendingAdds as jasmine.Spy).andCallThrough();
      AttachmentStore._pendingAddsByDraft[headerMessageId] = new Promise(() => {});
      spyOn(AppEnv, 'showErrorDialog');
    });

    afterEach(() => {
      delete AttachmentStore._pendingAddsByDraft[headerMessageId];
    });

    it('gives up without sending, says why, and waits again on the next Send', async () => {
      const sending = DraftStore._onSendDraft(headerMessageId);
      await flushPromises();
      advanceClock(19999);
      await flushPromises();
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(true);
      expect(AppEnv.showErrorDialog).not.toHaveBeenCalled();

      advanceClock(1);
      await sending;
      expect(AppEnv.showErrorDialog).toHaveBeenCalled();
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
      expect(DraftStore.isSendingDraft(headerMessageId)).toBe(false);
      expect(session.changes.commit).not.toHaveBeenCalled();
      expect(performSendAction).not.toHaveBeenCalled();

      DraftStore._onSendDraft(headerMessageId);
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(true);
    });
  });

  // The message list swaps an inline composer for the sending message once isSendingDraft is
  // true, which would unmount it before the files it is waiting for are inserted.
  it('is not marked as sending while it waits, but refuses a second Send', async () => {
    const sending = DraftStore._onSendDraft(headerMessageId);
    expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(true);
    await flushPromises();
    expect(DraftStore.isSendingDraft(headerMessageId)).toBe(false);

    await DraftStore._onSendDraft(headerMessageId);
    expect((AttachmentStore.waitForPendingAdds as jasmine.Spy).callCount).toBe(1);

    addsSettled('attached');
    await sending;
    expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
    expect(DraftStore.isSendingDraft(headerMessageId)).toBe(true);
    expect(performSendAction.callCount).toBe(1);
  });

  it('starts the undo-send window once the adds settle', async () => {
    (AppEnv.config.get as jasmine.Spy).andReturn(5000);
    const start = 1800000000000;
    spyOn(Date, 'now').andReturn(start);
    const queueTask = spyOn(Actions, 'queueTask');
    const sending = DraftStore._onSendDraft(headerMessageId);
    await flushPromises();
    expect(queueTask).not.toHaveBeenCalled();

    (Date.now as jasmine.Spy).andReturn(start + 3000);
    addsSettled('attached');
    await sending;
    const [task] = queueTask.argsForCall[0];
    expect(task.pluginId).toBe('send-later');
    expect(task.value.expiration * 1000).toBe(start + 8000);
    const [undo] = queueUndoOnlyTask.argsForCall[0];
    expect(undo.value).toEqual(task.value);
    expect(undo.undoValue).toEqual({ expiration: null, isUndoSend: true });
  });

  it('stays in the composer, not sending, when an add fails', async () => {
    const sending = DraftStore._onSendDraft(headerMessageId);
    await flushPromises();

    addsSettled('failed');
    await sending;
    expect(DraftStore.isSendingDraft(headerMessageId)).toBe(false);
    expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
    expect(session.changes.commit).not.toHaveBeenCalled();
    expect(performSendAction).not.toHaveBeenCalled();
  });

  describe('when the draft is discarded during the wait', () => {
    beforeEach(() => {
      spyOn(Actions, 'queueTask');
      spyOn(DraftStore, 'sessionForClientId').andCallThrough();
    });

    const discard = () =>
      DraftStore._onDestroyDraft({ accountId: 'account-1', headerMessageId, id: 'draft-1' });

    it('does not reopen or send it', async () => {
      const sending = DraftStore._onSendDraft(headerMessageId);
      await flushPromises();
      discard();

      addsSettled('attached');
      await sending;
      expect(DraftStore.sessionForClientId).not.toHaveBeenCalled();
      expect(DraftStore._draftSessions[headerMessageId]).toBeUndefined();
      expect(DraftStore.isSendingDraft(headerMessageId)).toBe(false);
      expect(DraftStore.isAwaitingAddsToSend(headerMessageId)).toBe(false);
      expect(performSendAction).not.toHaveBeenCalled();
    });

    it('does not send it when it had no session before the wait', async () => {
      delete DraftStore._draftSessions[headerMessageId];
      const sending = DraftStore._onSendDraft(headerMessageId);
      await flushPromises();
      discard();

      addsSettled('attached');
      await sending;
      expect(DraftStore.sessionForClientId).not.toHaveBeenCalled();
      expect(performSendAction).not.toHaveBeenCalled();
    });
  });

  it('does not send when its session was closed and replaced during the wait', async () => {
    const sending = DraftStore._onSendDraft(headerMessageId);
    await flushPromises();
    DraftStore._draftSessions[headerMessageId] = { ...session };

    addsSettled('attached');
    await sending;
    expect(performSendAction).not.toHaveBeenCalled();
  });

  it('sends a draft with no session before the wait once an add has opened one', async () => {
    delete DraftStore._draftSessions[headerMessageId];
    const sending = DraftStore._onSendDraft(headerMessageId);
    await flushPromises();
    DraftStore._draftSessions[headerMessageId] = session;

    addsSettled('attached');
    await sending;
    expect(performSendAction).toHaveBeenCalledWith({ draft });
  });
});
