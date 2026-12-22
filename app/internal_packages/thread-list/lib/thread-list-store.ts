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
    previousSelection = [],
  }: {
    previous?: QueryResultSet<Row>;
    next?: QueryResultSet<Row>;
    previousSelection?: Row[];
  } = {}) => {
    // Keeps the focus and keyboard cursor in sync with the thread list: when the focused
    // row, the keyboard cursor, or the whole multi-selection leaves the list, both move to
    // the nearest remaining row above the topmost removed one (the next newer message), or
    // the nearest one below when none is left above. Rows are matched by id, because mail
    // arriving in the same update shifts every offset.
    if (previous && next) {
      const focused = FocusedContentStore.focusedListItem('thread') as Row | null;
      const keyboard = FocusedContentStore.keyboardCursor('thread') as Row | null;
      const viewModeAutofocuses =
        FocusedPerspectiveStore.isShowingMail() &&
        (WorkspaceStore.layoutMode() === 'split' || WorkspaceStore.topSheet().root === true);

      const nextQ = next.query();
      const matchers = nextQ && nextQ.matchers();

      const notInSet = function (model: Row) {
        // A search's matchers say every thread matches; its results list every thread that does.
        if (matchers && nextQ.matchersCanEvaluate()) {
          if (nextQ.objectClass() === Message.name && !(model instanceof Message)) return false;
          return model.matches(matchers) === false;
        } else {
          return next.offsetOfId(model.id) === -1;
        }
      };

      const focusedRemoved = !!focused && notInSet(focused);
      const keyboardRemoved = !!keyboard && notInSet(keyboard);
      const selectionRemoved = previousSelection.length > 0 && previousSelection.every(notInSet);

      const removedIds = new Set(
        [focused, keyboard, ...previousSelection]
          .filter((item) => item && notInSet(item))
          .map((item) => item.id)
      );
      const previousIds = previous.ids();
      const topRemoved = previousIds.findIndex((id) => removedIds.has(id));
      const neighbourIds =
        topRemoved < 0
          ? []
          : [...previousIds.slice(0, topRemoved).reverse(), ...previousIds.slice(topRemoved + 1)];
      const replacementId = neighbourIds.find(
        (id) => !removedIds.has(id) && next.offsetOfId(id) !== -1
      );
      // May be null if that thread's model is not loaded
      const replacement = (replacementId && next.modelWithId(replacementId)) || null;

      if (viewModeAutofocuses && (focusedRemoved || (!focused && selectionRemoved))) {
        Actions.setFocus({ collection: 'thread', item: replacement, automatic: true });
      }

      if (keyboardRemoved || selectionRemoved) {
        Actions.setCursorPosition({ collection: 'thread', item: replacement });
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
