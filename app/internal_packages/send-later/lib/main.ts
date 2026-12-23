import { isEqual } from 'underscore';
import {
  ComponentRegistry,
  DatabaseStore,
  DraftStore,
  Message,
  SyncbackMetadataTask,
  SendActionsStore,
  Actions,
  SyncbackDraftTask,
  Task,
  TaskQueue,
  localized,
} from 'mailspring-exports';
import { HasTutorialTip } from 'mailspring-component-kit';

import SendLaterButton from './send-later-button';
import SendLaterStatus from './send-later-status';
import { PLUGIN_ID } from './send-later-constants';

let unlisteners: (() => void)[] = [];

const SendLaterButtonWithTip = HasTutorialTip(SendLaterButton, {
  title: localized('Send on your own schedule'),
  instructions: localized(
    'Schedule this message to send at the ideal time. Mailspring makes it easy to control the fabric of spacetime!'
  ),
});

// Mailsync applies the tasks of an account in the order they were queued, so once the last one is
// applied they all are.
const lastTaskApplied = new Map<string, Promise<unknown>>();
const pendingScheduleChanges = new Map<
  string,
  { accountId: string; value: Record<string, unknown> }
>();

// A change that never gets applied must not hold back a scheduled send forever. Mailsync waits 60
// seconds for a locked database (MailStore.cpp), then exits and restarts without the change.
const ApplyLimitMSec = 65 * 1000;

function trackQueuedTasks(
  tasks: Task | Task[],
  { preserveSendSchedule = false, requireLocalAck = false } = {}
) {
  for (const task of [].concat(tasks) as Task[]) {
    const applied = TaskQueue.waitForPerformLocal(task).catch(() => undefined);
    lastTaskApplied.set(
      task.accountId,
      Promise.race([applied, new Promise((resolve) => setTimeout(resolve, ApplyLimitMSec))])
    );
    const change =
      task instanceof SyncbackDraftTask && preserveSendSchedule
        ? {
            modelId: task.draft.id,
            value: task.draft.metadataObjectForPluginId(PLUGIN_ID)?.value,
          }
        : task instanceof SyncbackMetadataTask &&
            task.pluginId === PLUGIN_ID &&
            (preserveSendSchedule || (task.value?.isUndoSend && !requireLocalAck))
          ? {
              modelId: task.modelId,
              value: task.value,
            }
          : null;
    if (!change?.modelId || !change.value) continue;

    const { modelId, value } = change;
    const intent = { accountId: task.accountId, value };
    pendingScheduleChanges.set(modelId, intent);
    applied.then((result) => {
      if (
        result &&
        !result.error &&
        result.status !== Task.Status.Cancelled &&
        pendingScheduleChanges.get(modelId) === intent
      ) {
        pendingScheduleChanges.delete(modelId);
      }
    });
  }
}

async function restoreScheduleChanges(accountId: string, isCurrent: () => boolean) {
  for (const [modelId, intent] of [...pendingScheduleChanges]) {
    if (intent.accountId !== accountId) continue;
    const { value } = intent;
    const model = await DatabaseStore.find<Message>(Message, modelId);
    if (!isCurrent()) return;
    if (pendingScheduleChanges.get(modelId) !== intent) continue;
    if (
      !model?.draft ||
      model.accountId !== accountId ||
      isEqual(model.metadataObjectForPluginId(PLUGIN_ID)?.value, value)
    ) {
      pendingScheduleChanges.delete(modelId);
      continue;
    }
    // A draft save can carry stale body, recipients or attachments after a restart.
    Actions.queueTask(
      SyncbackMetadataTask.forSaving({ model, pluginId: PLUGIN_ID, value: { ...value } }),
      {
        preserveSendSchedule: true,
      }
    );
  }
}

function expiredScheduleOf(message: Message) {
  const schedule = message?.metadataForPluginId(PLUGIN_ID);
  return schedule?.expiration && schedule.expiration <= new Date() ? schedule : null;
}

function handleMetadataExpiration(change) {
  if (change.type !== 'metadata-expiration' || change.objectClass !== Message.name) {
    return;
  }

  change.objects.forEach((message: Message) => {
    if (!expiredScheduleOf(message)) {
      return;
    }
    if (message.draft) {
      sendIfStillExpired(message);
      return;
    }
    Actions.queueTask(
      SyncbackMetadataTask.forSaving({
        model: message,
        pluginId: PLUGIN_ID,
        value: {
          expiration: null,
        },
      })
    );
  });
}

/**
 * An expiration event is only a hint. MetadataExpirationWorker in Mailspring-Sync reads the draft
 * up to 500 ms before the event arrives and repeats the event until the expiration is cleared, so
 * by now the send may have been undone, rescheduled or started. The saved draft has every change
 * that was queued before the event. The session adds the ones this window hasn't saved.
 */
async function sendIfStillExpired({ accountId, headerMessageId }: Message) {
  // DraftStore refuses a second send while it is still confirming the schedule of the first.
  await DraftStore.waitForSendPreparation(headerMessageId);
  await lastTaskApplied.get(accountId);

  const saved = await DatabaseStore.findBy<Message>(Message, {
    accountId,
    headerMessageId,
    draft: true,
  });
  if (!expiredScheduleOf(saved)) {
    return;
  }
  const session = await DraftStore.sessionForClientId(headerMessageId);
  const schedule = expiredScheduleOf(session.draft());
  if (!schedule || pendingScheduleChanges.has(saved.id)) {
    return;
  }

  // No await between the check and the clear, so a repeated event finds nothing to send.
  session.changes.addPluginMetadata(PLUGIN_ID, { expiration: null });
  session.changes.commit().catch(AppEnv.reportError);

  const actionKey = schedule.actionKey || SendActionsStore.DefaultSendActionKey;
  Actions.sendDraft(headerMessageId, { actionKey, delay: 0 });
}

export function activate() {
  ComponentRegistry.register(SendLaterButtonWithTip, { role: 'Composer:ActionButton' });
  ComponentRegistry.register(SendLaterStatus, { role: 'DraftList:DraftStatus' });

  if (AppEnv.isMainWindow()) {
    unlisteners = [
      Actions.queueTask.listen(trackQueuedTasks),
      Actions.queueTasks.listen(trackQueuedTasks),
      Actions.mailsyncProcessReady.listen((accountId, isCurrent) =>
        restoreScheduleChanges(accountId, isCurrent).catch((error) => AppEnv.reportError(error))
      ),
      DatabaseStore.listen(handleMetadataExpiration),
    ];
  }
}

export function deactivate() {
  ComponentRegistry.unregister(SendLaterButtonWithTip);
  ComponentRegistry.unregister(SendLaterStatus);
  unlisteners.forEach((unlisten) => unlisten());
  unlisteners = [];
  pendingScheduleChanges.clear();
  lastTaskApplied.clear();
}

export function serialize() {}
