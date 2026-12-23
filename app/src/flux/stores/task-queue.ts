import _ from 'underscore';
import MailspringStore from 'mailspring-store';
import { Rx } from 'mailspring-exports';
import { Task } from '../tasks/task';
import DatabaseStore from './database-store';
import * as Actions from '../actions';
import { localized } from '../../intl';

// TaskQueue is constructed as a module-level side effect below (`export default
// new TaskQueue()`), and its constructor calls `Rx.Observable.fromQuery`, which
// only exists once `mailspring-observables` has run and patched it onto Rx.
// That normally happens because app-env.ts requires 'mailspring-observables'
// before 'mailspring-exports', but nothing enforces that ordering when this
// module is required directly or transitively before that point (this exact
// scenario has caused "Rx.Observable.fromQuery is not a function" crashes in
// production). Importing it here guarantees the patch is applied before we
// construct the singleton below, regardless of require order elsewhere.
import 'mailspring-observables';

/*
Public: The TaskQueue is a Flux-compatible Store that manages a queue of {Task}
objects. Each {Task} represents an individual API action, like sending a draft
or marking a thread as "read". Tasks optimistically make changes to the app's
local cache and encapsulate logic for performing changes on the server, rolling
back in case of failure, and waiting on dependent tasks.

The TaskQueue is essential to offline mode in N1. It automatically pauses
when the user's internet connection is unavailable and resumes when online.

The task queue is persisted to disk, ensuring that tasks are executed later,
even if the user quits N1.

The TaskQueue is only available in the app's main window. Rather than directly
queuing tasks, you should use the {Actions} to interact with the {TaskQueue}.
Tasks queued from secondary windows are serialized and sent to the application's
main window via IPC.

## Queueing a Task

```javascript
if (this._thread && this._thread.unread) {
  Actions.queueTask(new ChangeStarredTask({threads: [this._thread], starred: true}))
}
```

## Dequeueing a Task

```javascript
Actions.dequeueMatchingTask({
  type: 'DestroyCategoryTask',
  matching: {
    categoryId: 'bla',
  }
})
*/

const LocalFailureMessages = {
  'account-unavailable': () => localized('The account is unavailable. Please try again.'),
  'task-lost': () => localized('Sync stopped before saving this change. Please try again.'),
  'task-unconfirmed': () =>
    localized('Sync stopped before confirming this change. Check the result before trying again.'),
};

export class TaskLocalError extends Error {
  constructor(public readonly code: keyof typeof LocalFailureMessages) {
    super(LocalFailureMessages[code]());
  }
}

const terminalStatuses = [Task.Status.Complete, Task.Status.Cancelled];

class TaskQueue extends MailspringStore {
  _queue: Task[] = [];
  _completed: Task[] = [];
  _currentSequentialId = Date.now();

  _waitingForLocal: Array<{
    task: Task;
    resolve: (arg: any) => void;
    reject?: (error: Error) => void;
  }> = [];
  _interruptedTasks = new WeakMap<Task, Task | TaskLocalError>();
  _waitingForRemote: Array<{
    task: Task;
    resolve: (arg: any) => void;
    reject: (error: TaskLocalError) => void;
  }> = [];

  constructor() {
    super();
    Rx.Observable.fromQuery(DatabaseStore.findAll<Task>(Task)).subscribe(
      this._onQueueChangedDebounced
    );
    this.listenTo(
      Actions.taskLocalResult,
      (accountId: string, id: string, result: Task | TaskLocalError['code']) => {
        const outcome = typeof result === 'string' ? new TaskLocalError(result) : result;
        this._waitingForLocal = this._waitingForLocal.filter(({ task, resolve, reject }) => {
          if (task.accountId !== accountId || task.id !== id) return true;
          this._interruptedTasks.set(task, outcome);
          if (outcome instanceof TaskLocalError) reject?.(outcome);
          else resolve(outcome);
          return false;
        });
        this._waitingForRemote = this._waitingForRemote.filter(({ task, resolve, reject }) => {
          if (task.accountId !== accountId || task.id !== id) return true;
          this._interruptedTasks.set(task, outcome);
          if (outcome instanceof TaskLocalError) reject(outcome);
          else if (terminalStatuses.includes(outcome.status)) resolve(outcome);
          else return true;
          return false;
        });
      }
    );
    this.listenTo(Actions.recheckRemoteTaskWaits, async (accountId: string) => {
      const id = this._waitingForRemote
        .filter(({ task }) => task.accountId === accountId)
        .map(({ task }) => task.id);
      if (!id.length) return;
      // A task can commit its terminal row after the local ack and before the last delta.
      try {
        const finished = await DatabaseStore.findAll<Task>(Task, {
          accountId,
          id,
          status: terminalStatuses,
        });
        this._resolveRemoteWaits(finished);
      } catch (error) {
        AppEnv.reportError(error);
      }
    });
  }

  _onQueueChangedDebounced = _.throttle((tasks: Task[]) => {
    this._queue = tasks.filter((t) => !terminalStatuses.includes(t.status));
    this._completed = tasks.filter((t) => terminalStatuses.includes(t.status));
    const all = [...this._queue, ...this._completed];

    this._waitingForLocal = this._waitingForLocal.filter(({ task, resolve }) => {
      const match = all.find((t) => task.id === t.id && task.accountId === t.accountId);
      if (match && match.hasRunLocally()) {
        resolve(match);
        return false;
      }
      return true;
    });

    this._resolveRemoteWaits(this._completed);
    this.trigger();
  }, 150);

  _resolveRemoteWaits(finished: Task[]) {
    this._waitingForRemote = this._waitingForRemote.filter(({ task, resolve }) => {
      const match = finished.find((t) => task.id === t.id && task.accountId === t.accountId);
      if (match) {
        this._interruptedTasks.set(task, match);
        resolve(match);
        return false;
      }
      return true;
    });
  }

  queue() {
    return this._queue;
  }

  completed() {
    return this._completed;
  }

  allTasks() {
    return [...this._queue, ...this._completed];
  }

  findTasks(
    typeOrClass: string | typeof Task,
    matching = {},
    { includeCompleted }: { includeCompleted?: boolean } = {}
  ) {
    const type = typeof typeOrClass === 'string' ? typeOrClass : typeOrClass.name;
    const tasks = includeCompleted ? [...this._queue, ...this._completed] : this._queue;

    const matches = tasks.filter((task) => {
      if (task.constructor.name !== type) {
        return false;
      }
      if (matching instanceof Function) {
        return matching(task);
      }
      return _.isMatch(task, matching);
    });

    return matches;
  }

  waitForPerformLocal = <T extends Task>(task: T) => {
    // In Playwright E2E tests, mailsync is not running so tasks are never
    // executed. Resolve immediately to unblock draft creation and other flows.
    if (process.env.PLAYWRIGHT) {
      return Promise.resolve(task);
    }

    const upToDateTask = [...this._queue, ...this._completed].find(
      (t) => t.id === task.id && t.accountId === task.accountId
    );
    if (upToDateTask && upToDateTask.hasRunLocally()) {
      return Promise.resolve(upToDateTask as T);
    }

    const interrupted = this._interruptedTasks.get(task);
    if (interrupted instanceof TaskLocalError) return Promise.reject(interrupted);
    if (interrupted) return Promise.resolve(interrupted as T);

    return new Promise<T>((resolve, reject) => {
      this._waitingForLocal.push({ task, resolve, reject });
    });
  };

  queueAndWaitForLocal<T extends Task>(task: T): Promise<T> {
    this._interruptedTasks.delete(task);
    return new Promise((resolve, reject) => {
      const waiter = { task, resolve, reject };
      this._waitingForLocal.push(waiter);
      try {
        Actions.queueTask(task, { requireLocalAck: true });
      } catch (err) {
        this._waitingForLocal = this._waitingForLocal.filter((entry) => entry !== waiter);
        reject(err);
      }
    });
  }

  waitForPerformRemote = <T extends Task>(task: T) => {
    const finished = this._completed.find(
      (t) => t.id === task.id && t.accountId === task.accountId
    );
    if (finished) return Promise.resolve(finished as T);

    const interrupted = this._interruptedTasks.get(task);
    if (interrupted instanceof TaskLocalError) return Promise.reject(interrupted);
    if (interrupted && terminalStatuses.includes(interrupted.status)) {
      return Promise.resolve(interrupted as T);
    }

    return new Promise<T>((resolve, reject) => {
      this._waitingForRemote.push({ task, resolve, reject });
    });
  };
}

export default new TaskQueue();
