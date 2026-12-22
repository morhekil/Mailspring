import {
  Actions,
  Thread,
  QueryResultSet,
  WorkspaceStore,
  FocusedContentStore,
  FocusedPerspectiveStore,
} from 'mailspring-exports';
import ThreadListStore from '../lib/thread-list-store';

const thread = (id: string, unread = false) =>
  new Thread({ id, accountId: TEST_ACCOUNT_ID, unread });

// The thread list's result sets, reduced to the calls the store makes on them.
const resultSet = (threads: Thread[]) =>
  ({
    query: (): null => null,
    ids: () => threads.map((t) => t.id),
    offsetOfId: (id: string) => threads.findIndex((t) => t.id === id),
    modelWithId: (id: string) => threads.find((t) => t.id === id),
  }) as unknown as QueryResultSet<Thread>;

describe('ThreadListStore', function () {
  describe('when the open thread leaves the list', function () {
    beforeEach(function () {
      this.newer = thread('newer');
      this.open = thread('open');
      this.older = thread('older');

      spyOn(Actions, 'setFocus');
      spyOn(Actions, 'setCursorPosition');
      spyOn(FocusedPerspectiveStore, 'isShowingMail').andReturn(true);
      spyOn(WorkspaceStore, 'layoutMode').andReturn('split');
      spyOn(FocusedContentStore, 'focusedListItem').andReturn(this.open);
      spyOn(FocusedContentStore, 'keyboardCursor').andReturn(null);

      this.remove = () =>
        ThreadListStore._onDataChanged({
          previous: resultSet([this.newer, this.open, this.older]),
          next: resultSet([this.newer, this.older]),
        });
    });

    it('opens the thread above and says the app chose it', function () {
      this.remove();
      expect(Actions.setFocus).toHaveBeenCalledWith({
        collection: 'thread',
        item: this.newer,
        automatic: true,
      });
    });

    it('opens the thread above when new mail arrives in the same update', function () {
      const starred = thread('starred');
      ThreadListStore._onDataChanged({
        previous: resultSet([starred, this.newer, this.open, this.older]),
        next: resultSet([starred, thread('new1'), thread('new2'), this.newer, this.older]),
      });
      expect(Actions.setFocus).toHaveBeenCalledWith({
        collection: 'thread',
        item: this.newer,
        automatic: true,
      });
    });

    it('opens the thread below when the top thread is removed', function () {
      ThreadListStore._onDataChanged({
        previous: resultSet([this.open, this.older]),
        next: resultSet([thread('new'), this.older]),
      });
      expect(Actions.setFocus).toHaveBeenCalledWith({
        collection: 'thread',
        item: this.older,
        automatic: true,
      });
    });
  });

  describe('when every selected thread leaves the list', function () {
    it('focuses the thread above the topmost one', function () {
      const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((id) => thread(id));
      spyOn(Actions, 'setFocus');
      spyOn(Actions, 'setCursorPosition');
      spyOn(FocusedPerspectiveStore, 'isShowingMail').andReturn(true);
      spyOn(WorkspaceStore, 'layoutMode').andReturn('split');
      spyOn(FocusedContentStore, 'focusedListItem').andReturn(null);
      spyOn(FocusedContentStore, 'keyboardCursor').andReturn(d);

      ThreadListStore._onDataChanged({
        previous: resultSet([a, b, c, d, e]),
        next: resultSet([a, c, e]),
        previousSelection: [d, b],
      });
      expect(Actions.setFocus).toHaveBeenCalledWith({
        collection: 'thread',
        item: a,
        automatic: true,
      });
      expect(Actions.setCursorPosition).toHaveBeenCalledWith({ collection: 'thread', item: a });
    });
  });
});
