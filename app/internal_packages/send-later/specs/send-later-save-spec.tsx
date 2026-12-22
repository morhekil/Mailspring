import React from 'react';
import ReactDOM from 'react-dom';
import {
  Actions,
  DraftEditingSession,
  FeatureUsageStore,
  Message,
  SyncbackDraftTask,
  TaskQueue,
} from 'mailspring-exports';
import SendLaterButton from '../lib/send-later-button';
import { PLUGIN_ID } from '../lib/send-later-constants';

// The main window sends a draft when its saved schedule expires, so a change made in another
// window has to be saved at once to count.
describe('Changing a Send Later schedule', () => {
  const node = document.createElement('div');
  let button: SendLaterButton;
  let session: DraftEditingSession;
  let unlisten: () => void;
  let savedSchedules: any[];

  beforeEach(() => {
    const draft = new Message({ accountId: 'a1', headerMessageId: 'h1', draft: true, body: '' });
    draft.directlyAttachMetadata(PLUGIN_ID, { expiration: new Date(2099, 0) });
    session = new DraftEditingSession('h1', draft);
    spyOn(TaskQueue, 'waitForPerformLocal').andReturn(Promise.resolve());
    spyOn(FeatureUsageStore, 'markUsedOrUpgrade').andReturn(Promise.resolve());
    spyOn(AppEnv, 'isComposerWindow').andReturn(false);
    savedSchedules = [];
    unlisten = Actions.queueTask.listen((task) => {
      if (task instanceof SyncbackDraftTask) {
        savedSchedules.push(task.draft.metadataForPluginId(PLUGIN_ID).expiration);
      }
    });
    button = ReactDOM.render(
      <SendLaterButton draft={session.draft()} session={session} isValidDraft={() => true} />,
      node
    ) as any;
  });

  afterEach(() => {
    unlisten();
    session.teardown();
    ReactDOM.unmountComponentAtNode(node);
  });

  it('saves a cancellation at once', () => {
    button.onCancelSendLater();
    expect(savedSchedules).toEqual([null]);
  });

  it('saves a cancellation at once while the engine is still applying an earlier edit', () => {
    (TaskQueue.waitForPerformLocal as jasmine.Spy).andReturn(new Promise(() => {}));
    session.changes.add({ subject: 'Edited' });
    session.changes.commit();
    expect(savedSchedules).toEqual([new Date(2099, 0)]);
    button.onCancelSendLater();
    expect(savedSchedules).toEqual([new Date(2099, 0), null]);
  });

  it('saves a new time at once', () => {
    const date = new Date(2099, 1);
    button.onAssignSendLaterDate(date);
    expect(savedSchedules).toEqual([date]);
  });
});
