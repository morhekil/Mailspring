import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';

import {
  Actions,
  DatabaseStore,
  Message,
  SyncbackMetadataTask,
  UndoRedoStore,
} from 'mailspring-exports';
import UndoRedoToast from '../lib/undo-redo-toast';
import { PLUGIN_ID } from '../../send-later/lib/send-later-constants';
import DatabaseObjectRegistry from '../../../src/registries/database-object-registry';

describe('UndoRedoToast', function undoRedoToast() {
  let node: HTMLElement;

  beforeEach(() => {
    node = document.createElement('div');
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(node);
  });

  describe('Send now instead', () => {
    for (const [description, isUndoSend, offset, visible] of [
      ['shows a pending Undo Send when the footer mounts after acknowledgement', true, 5000, true],
      ['does not replay an expired Undo Send when the footer mounts', true, -1000, false],
      ['does not replay an ordinary undo when the footer mounts', false, 5000, false],
    ] as const) {
      it(description, () => {
        const now = 1800000000000;
        spyOn(Date, 'now').andReturn(now);
        const task = new SyncbackMetadataTask({
          value: { expiration: (now + offset) / 1000, isUndoSend },
          undoValue: { expiration: null },
        });
        spyOn(UndoRedoStore, 'getMostRecent').andReturn({ id: 'block-1', tasks: [task] });

        ReactDOM.render(<UndoRedoToast />, node);

        expect(Boolean(node.querySelector('.send-action-text'))).toBe(visible);
        expect(Boolean(node.querySelector('.content'))).toBe(visible);
      });
    }

    it('brings the expiration forward using the queued send action when the database row is stale', async () => {
      ReactDOM.render(<UndoRedoToast />, node);
      const undoSendMetadata = {
        expiration: new Date(Date.now() + 5000),
        isUndoSend: true,
        actionKey: 'send-and-archive',
      };
      const draft = new Message({
        id: 'draft-1',
        accountId: 'a1',
        headerMessageId: 'h1',
        draft: true,
      });
      draft.directlyAttachMetadata(PLUGIN_ID, { ...undoSendMetadata, actionKey: 'send' });
      const undoSendTask = SyncbackMetadataTask.forSaving({
        model: draft,
        pluginId: PLUGIN_ID,
        value: undoSendMetadata,
        undoValue: { expiration: null, isUndoSend: true },
      });
      spyOn(DatabaseStore, 'find').andReturn(Promise.resolve(draft));
      spyOn(UndoRedoStore, 'getMostRecent').andReturn({ id: 'block-1', tasks: [undoSendTask] });
      spyOn(Actions, 'queueTask');
      UndoRedoStore.trigger();

      const before = Math.floor(Date.now() / 1000);
      Simulate.click(node.querySelector('.send-action-text').parentElement);
      await new Promise((resolve) => setImmediate(resolve));

      expect((Actions.queueTask as any).callCount).toBe(1);
      const task = (Actions.queueTask as any).mostRecentCall.args[0];
      expect(task.modelId).toBe('draft-1');
      expect(task.pluginId).toBe(PLUGIN_ID);
      expect(task.value.actionKey).toBe('send-and-archive');
      expect(task.value.isUndoSend).toBe(true);
      expect(task.value.expiration >= before).toBe(true);
      expect(task.value.expiration <= Math.floor(Date.now() / 1000)).toBe(true);
    });
  });

  it('registers Undo Send when the task arrives from a popout through IPC', () => {
    const draft = new Message({
      id: 'draft-1',
      accountId: 'a1',
      headerMessageId: 'h1',
      draft: true,
    });
    const task = SyncbackMetadataTask.forSaving({
      model: draft,
      pluginId: PLUGIN_ID,
      value: { expiration: new Date(Date.now() + 5000), isUndoSend: true },
      undoValue: { expiration: null, isUndoSend: true },
    });
    const hydrated = DatabaseObjectRegistry.deserialize(
      'SyncbackMetadataTask',
      JSON.stringify(task)
    );
    expect(hydrated.canBeUndone).toBe(true);
  });
});
