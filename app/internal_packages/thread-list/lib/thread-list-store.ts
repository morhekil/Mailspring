import MailspringStore from 'mailspring-store';

import {
  Rx,
  Actions,
  Thread,
  Message,
  QueryResultSet,
  WorkspaceStore,
  FocusedContentStore,
  FocusedPerspectiveStore,
  MutableQuerySubscription,
} from 'mailspring-exports';
import { ListTabular, ListDataSource } from 'mailspring-component-kit';
import ThreadListDataSource from './thread-list-data-source';

type Row = Thread | Message;

class ThreadListStore extends MailspringStore {
  _dataSource?: ListDataSource;
  _dataSourceUnlisten: () => void;

  constructor() {
    super();
    this.listenTo(FocusedPerspectiveStore, this._onPerspectiveChanged);
    AppEnv.config.onDidChange(
      'core.reading.showStarredConversationsFirst',
      this._onThreadOrderChanged
    );
    AppEnv.config.onDidChange('core.reading.groupByConversation', this._onPerspectiveChanged);
    this.createListDataSource();
  }

  dataSource = () => {
    return this._dataSource;
  };

  private _folderQuery() {
    if (AppEnv.config.get('core.reading.groupByConversation')) return null;
    return FocusedPerspectiveStore.current().folderMessagesQuery();
  }

  createListDataSource = () => {
    if (typeof this._dataSourceUnlisten === 'function') {
      this._dataSourceUnlisten();
    }

    if (this._dataSource) {
      this._dataSource.cleanup();
      this._dataSource = null;
    }

    const query = this._folderQuery();
    const subscription = query
      ? new MutableQuerySubscription<Message>(query, {
          emitResultSet: true,
          updateOnSeparateThread: true,
        })
      : FocusedPerspectiveStore.current().threads();
    if (subscription) {
      this._dataSource = new ThreadListDataSource(subscription as MutableQuerySubscription<Row>);
      this._dataSourceUnlisten = this._dataSource.listen(this._onDataChanged, this);
    } else {
      this._dataSource = new ListTabular.DataSource.Empty();
    }

    this.trigger(this);
    Actions.setFocus({ collection: 'thread', item: null });
    Actions.setCursorPosition({ collection: 'thread', item: null });
  };

  selectionObservable = () => {
    return Rx.Observable.fromListSelection<Row>(this).map((items) => items.map(Thread.forListItem));
  };

  // Inbound Events

  _onPerspectiveChanged = () => {
    this.createListDataSource();
  };

  _onThreadOrderChanged = () => {
    const query = this._folderQuery() || FocusedPerspectiveStore.current().categoryThreadsQuery();
    if (query && this._dataSource instanceof ThreadListDataSource) {
      this._dataSource.replaceQuery(query);
    }
  };

  _onDataChanged = ({
    previous,
    next,
  }: { previous?: QueryResultSet<Row>; next?: QueryResultSet<Row> } = {}) => {
    // This code keeps the focus and keyboard cursor in sync with the thread list.
    // When the thread list changes, it looks to see if the focused thread is gone,
    // or no longer matches the query criteria and advances the focus to the next
    // thread.

    // This means that removing a thread from view in any way causes selection
    // to advance to the adjacent thread. Nice and declarative.
    if (previous && next) {
      const focused = FocusedContentStore.focusedListItem('thread') as Row | null;
      const keyboard = FocusedContentStore.keyboardCursor('thread') as Row | null;
      const viewModeAutofocuses =
        FocusedPerspectiveStore.isShowingMail() &&
        (WorkspaceStore.layoutMode() === 'split' || WorkspaceStore.topSheet().root === true);

      const nextQ = next.query();
      const matchers = nextQ && nextQ.matchers();

      const focusedIndex = focused ? previous.offsetOfId(focused.id) : -1;
      const keyboardIndex = keyboard ? previous.offsetOfId(keyboard.id) : -1;

      const nextItemFromIndex = (i: number) => {
        let nextIndex;
        if (
          i > 0 &&
          ((next.modelAtOffset(i - 1) && next.modelAtOffset(i - 1).unread) || i >= next.count())
        ) {
          nextIndex = i - 1;
        } else {
          nextIndex = i;
        }

        // May return null if no thread is loaded at the next index
        return next.modelAtOffset(nextIndex);
      };

      const notInSet = function (model: Row) {
        // A search's matchers say every thread matches; its results list every thread that does.
        if (matchers && nextQ.matchersCanEvaluate()) {
          if (nextQ.objectClass() === Message.name && !(model instanceof Message)) return false;
          return model.matches(matchers) === false;
        } else {
          return next.offsetOfId(model.id) === -1;
        }
      };

      if (viewModeAutofocuses && focused && notInSet(focused)) {
        Actions.setFocus({
          collection: 'thread',
          item: nextItemFromIndex(focusedIndex),
          automatic: true,
        });
      }

      if (keyboard && notInSet(keyboard)) {
        Actions.setCursorPosition({
          collection: 'thread',
          item: nextItemFromIndex(keyboardIndex),
        });
      }

      const previousQuery = previous.query();
      const dataSource = this._dataSource;
      if (!previousQuery || !nextQ || !(dataSource instanceof ThreadListDataSource)) {
        return;
      }
      const previousSort = previousQuery.orderSortDescriptors()[0]?.attr.modelKey;
      const nextSort = nextQ.orderSortDescriptors()[0]?.attr.modelKey;
      const starredOrderChanged =
        previousSort !== nextSort ||
        (nextSort === 'starred' && previous.range().isEqual(next.range()));
      const active = () =>
        dataSource.selection.count()
          ? FocusedContentStore.keyboardCursor('thread')
          : FocusedContentStore.focusedListItem('thread') ||
            FocusedContentStore.keyboardCursor('thread');
      const anchor = active() as Row | null;
      if (starredOrderChanged && anchor) {
        const previousOffset = previous.offsetOfId(anchor.id);
        if (
          previousOffset >= 0 &&
          previousOffset !== next.offsetOfId(anchor.id) &&
          !notInSet(anchor)
        ) {
          dataSource
            .revealThread(anchor.id, () => active()?.id === anchor.id)
            .catch((error) => AppEnv.reportError(error));
        }
      }
    }
  };
}

export default new ThreadListStore();
