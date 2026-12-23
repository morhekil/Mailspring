import {
  Actions,
  Thread,
  DatabaseStore,
  TaskFactory,
  SendActionsStore,
  localized,
} from 'mailspring-exports';

export const name = 'SendAndArchiveExtension';

export function sendActions() {
  return [
    {
      title: 'Send and Archive',
      iconUrl: 'mailspring://send-and-archive/images/composer-archive@2x.png',
      isAvailableForDraft({ draft }) {
        return draft.threadId;
      },
      async performSendAction({ draft }) {
        const outgoing = draft.clone();
        outgoing.replyCategoryId = undefined;
        await SendActionsStore.DefaultSendAction.performSendAction({ draft: outgoing });

        if (!draft.threadId) return;

        try {
          const threads = await DatabaseStore.modelify(Thread, [draft.threadId]);
          const tasks = TaskFactory.tasksForArchiving({ source: 'Send and Archive', threads });
          Actions.queueTasks(tasks);
        } catch (error) {
          AppEnv.reportError(error, { headerMessageId: draft.headerMessageId });
          AppEnv.showErrorDialog(
            localized('The message was queued, but the conversation could not be archived.')
          );
        }
      },
    },
  ];
}
