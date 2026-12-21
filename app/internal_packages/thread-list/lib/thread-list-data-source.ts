import {
  Rx,
  ObservableListDataSource,
  DatabaseStore,
  Thread,
  Message,
  QueryResultSet,
  QuerySubscription,
  MutableQuerySubscription,
} from 'mailspring-exports';
import ModelQuery from '../../../src/flux/models/query';

const _observableForThreadMessages = (id: string, initialModels: Message[]) => {
  const subscription = new QuerySubscription<Message>(
    DatabaseStore.findAll<Message>(Message, { threadId: id }),
    {
      initialModels: initialModels,
      emitResultSet: true,
    }
  );
  return Rx.Observable.fromNamedQuerySubscription(`message-${id}`, subscription);
};

const _flatMapJoiningMessages = ($threadsResultSet) => {
  // DatabaseView leverages `QuerySubscription` for threads /and/ for the
  // messages on each thread, which are passed to out as `thread.__messages`.
  let $messagesResultSets = {};

  // 2. when we receive a set of threads, we check to see if we have message
  //    observables for each thread. If threads have been added to the result set,
  //    we make a single database query and load /all/ the message metadata for
  //    the new threads at once. (This is a performance optimization -it's about
  //    ~80msec faster than making 100 queries for 100 new thread ids separately.)
  return (
    $threadsResultSet
      .flatMapLatest((threadsResultSet) => {
        const missingIds = threadsResultSet.ids().filter((id) => !$messagesResultSets[id]);
        let promise = null;
        if (missingIds.length === 0) {
          promise = Promise.resolve([threadsResultSet, []]);
        } else {
          promise = DatabaseStore.findAll<Message>(Message, { threadId: missingIds }).then(
            (messages) => {
              return Promise.resolve([threadsResultSet, messages]);
            }
          );
        }
        return Rx.Observable.fromPromise(promise);
      })
      // 3. when that finishes, we group the loaded messsages by threadId and create
      //    the missing observables. Creating a query subscription would normally load
      //    an initial result set. To avoid that, we just hand new subscriptions the
      //    results we loaded in #2.
      .flatMapLatest(([threadsResultSet, messagesForNewThreads]) => {
        const messagesGrouped = {};
        for (const message of messagesForNewThreads) {
          if (messagesGrouped[message.threadId] == null) {
            messagesGrouped[message.threadId] = [];
          }
          messagesGrouped[message.threadId].push(message);
        }

        const oldSets = $messagesResultSets;
        $messagesResultSets = {};

        const sets = threadsResultSet.ids().map((id) => {
          $messagesResultSets[id] =
            oldSets[id] || _observableForThreadMessages(id, messagesGrouped[id]);
          return $messagesResultSets[id];
        });
        sets.unshift(Rx.Observable.from([threadsResultSet]));

        // 4. We use `combineLatest` to merge the message observables into a single
        //    stream (like Promise.all).  When /any/ of them emit a new result set, we
        //    trigger.
        return Rx.Observable.combineLatest(sets);
      })
      .flatMapLatest(([threadsResultSet, ...messagesResultSets]) => {
        const threadsWithMessages = {};
        threadsResultSet.models().forEach((thread, idx) => {
          const clone = new Thread(thread) as any;
          clone.__messages = messagesResultSets[idx] ? messagesResultSets[idx].models() : [];
          clone.__messages = clone.__messages.filter((m) => !m.isHidden());
          threadsWithMessages[clone.id] = clone;
        });

        return Rx.Observable.from([
          QueryResultSet.setByApplyingModels(threadsResultSet, threadsWithMessages),
        ]);
      })
  );
};

type Row = Thread | Message;

class ThreadListDataSource extends ObservableListDataSource {
  private pendingReveal?: {
    id: string;
    query: ModelQuery<Row> | ModelQuery<Row[]>;
    stillFocused: () => boolean;
  };
  private revealVersion = 0;

  constructor(private readonly subscription: MutableQuerySubscription<Row>) {
    let $resultSetObservable = Rx.Observable.fromNamedQuerySubscription(
      'thread-list',
      subscription
    );
    const showsIndividualMessages = subscription.query()?.objectClass() === Message.name;
    if (!showsIndividualMessages) {
      $resultSetObservable = _flatMapJoiningMessages($resultSetObservable);
    }
    // Keep four preceding pages available when scrolling individual messages back up.
    super($resultSetObservable, (range) =>
      subscription.replaceRange(range, showsIndividualMessages ? 200 : 0)
    );
  }

  replaceQuery(query: ModelQuery<Row[]>) {
    this.cancelPendingReveal();
    const { offset, limit } = this.subscription.query().range();
    this.subscription.replaceQuery(query.offset(offset).limit(limit));
  }

  async revealThread(id: string, stillFocused: () => boolean) {
    this.cancelPendingReveal();
    const version = this.revealVersion;
    const loadedOffset = this.indexOfId(id);
    if (loadedOffset >= 0) {
      this.requestScrollToOffset(loadedOffset);
      return;
    }

    const query = this.subscription.query();
    const allIds = query.clone().offset(null).limit(null).idsOnly().background();
    const ids = await DatabaseStore.run<string[]>(allIds, { format: false });
    if (version !== this.revealVersion || query !== this.subscription.query() || !stillFocused()) {
      return;
    }
    const offset = ids.indexOf(id);
    if (offset < 0) {
      return;
    }

    this.setRetainedRange({ start: offset, end: offset + 1 });
    this.pendingReveal = { id, stillFocused, query: this.subscription.query() };
  }

  protected _onResultSetReceived = (next: QueryResultSet<Row>) => {
    const pending = this.pendingReveal;
    if (!pending) {
      return;
    }
    if (!pending.stillFocused() || pending.query !== this.subscription.query()) {
      this.cancelPendingReveal();
      return;
    }
    // Message updates can emit the previous window while the new one loads.
    if (!next.query().range().isEqual(pending.query.range())) {
      return;
    }
    this.pendingReveal = undefined;
    const offset = next.offsetOfId(pending.id);
    if (offset >= 0) {
      this.requestedScrollOffset = offset;
    }
  };

  private cancelPendingReveal() {
    this.revealVersion += 1;
    this.pendingReveal = undefined;
    this.requestedScrollOffset = undefined;
  }

  cleanup() {
    this.cancelPendingReveal();
    return super.cleanup();
  }
}

export default ThreadListDataSource;
