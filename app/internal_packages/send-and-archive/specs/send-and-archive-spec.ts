import { Actions, DatabaseStore, Message, SendActionsStore, TaskFactory } from 'mailspring-exports';
import { sendActions } from '../lib/send-and-archive-extension';

describe('SendAndArchive', function () {
  it('keeps the reply out of the Inbox being archived', () => {
    waitsForPromise(async () => {
      const draft = new Message({ threadId: 't', replyCategoryId: 'inbox' });
      const send = spyOn(SendActionsStore.DefaultSendAction, 'performSendAction');
      spyOn(DatabaseStore, 'modelify').andReturn(Promise.resolve([]));
      spyOn(TaskFactory, 'tasksForArchiving').andReturn([]);
      spyOn(Actions, 'queueTasks');
      await sendActions()[0].performSendAction({ draft });
      expect(send.mostRecentCall.args[0].draft.replyCategoryId).toBeFalsy();
      expect(draft.replyCategoryId).toBe('inbox');
    });
  });
});
