import _ from 'underscore';
import { ipcRenderer } from 'electron';
import {
  Account,
  AccountStore,
  Actions,
  Contact,
  DatabaseStore,
  Message,
  TaskQueue,
  ChangeStarredTask,
  SendDraftTask,
} from 'mailspring-exports';
import MailsyncBridge from '../src/flux/mailsync-bridge';
import { MailsyncProcess } from '../src/mailsync-process';
import KeyManager from '../src/key-manager';
import { IdentityStore } from '../src/flux/stores/identity-store';

describe('MailsyncBridge account clients', function () {
  let accounts: Account[];
  let bridge: MailsyncBridge;

  const account = (settings: object) =>
    new Account({
      id: 'acct-1',
      emailAddress: 'ben@contoso.com',
      provider: 'office365',
      syncState: Account.SYNC_STATE_OK,
      settings,
    } as any);

  beforeEach(function () {
    accounts = [account({ imap_host: 'outlook.office365.com' })];
    spyOn(AccountStore, 'accounts').andCallFake(() => accounts);
    spyOn(KeyManager, '_getKeyHash').andReturn(Promise.resolve({}));
    spyOn(KeyManager, 'insertAccountSecrets').andCallFake((a) => Promise.resolve(a));
    spyOn(MailsyncProcess.prototype, 'sync');
    spyOn(MailsyncProcess.prototype, 'kill');
    // ensureClients is throttled at construction; run each call straight through.
    spyOn(_, 'throttle').andCallFake((fn) => fn);
    bridge = new MailsyncBridge();
  });

  it('leaves a running client alone when the account settings change', async function () {
    await bridge.ensureClients();
    const first = bridge.clients()['acct-1'];
    expect(first).toBeDefined();

    accounts = [account({ imap_host: 'outlook.office365.com', graph_send: true })];
    await bridge.ensureClients();
    expect(bridge.clients()['acct-1']).toBe(first);
    expect(MailsyncProcess.prototype.kill).not.toHaveBeenCalled();
  });

  it('relaunches a running client with the settings onboarding saved', async function () {
    await bridge.ensureClients();
    const first = bridge.clients()['acct-1'];

    await bridge._onRestartAccountSync(
      account({ imap_host: 'outlook.office365.com', graph_send: true })
    );
    const second = bridge.clients()['acct-1'];
    expect(second).not.toBe(first);
    expect((second.account as any).settings.graph_send).toBe(true);
    expect((MailsyncProcess.prototype.kill as jasmine.Spy).calls.length).toBe(1);
  });

  it('does not launch a client for an account it is not running', async function () {
    await bridge._onRestartAccountSync(account({ imap_host: 'outlook.office365.com' }));
    expect(bridge.clients()['acct-1']).toBeUndefined();
  });

  it('wakes the original account when another account queues its action flag sync', async function () {
    const original = account({}).clone();
    original.id = 'acct-2';
    accounts.push(original);
    await bridge.ensureClients();
    const sender = bridge.clients()['acct-1'];
    const source = bridge.clients()[original.id];
    const sends = spyOn(sender, 'sendMessage');
    const wakes = spyOn(source, 'sendMessage');
    const data = {
      __cls: 'SyncMessageActionFlagsTask',
      id: 'source-flag-task',
      aid: original.id,
      status: 'remote',
    };
    sender.emit('deltas', [
      JSON.stringify({ type: 'persist', modelClass: 'Task', modelJSONs: [data] }),
    ]);
    expect(wakes).toHaveBeenCalledWith({ type: 'wake-workers' });
    expect(sends).not.toHaveBeenCalled();
  });

  it('leaves an account alone while its cache is being reset', async function () {
    spyOn(IdentityStore, 'identity').andReturn(null);
    let finishReset: () => void;
    spyOn(MailsyncProcess.prototype, 'resetCache').andCallFake(
      () => new Promise<void>((resolve) => (finishReset = resolve))
    );
    await bridge.ensureClients();
    const resetting = bridge.resetCacheForAccount(accounts[0], { silent: true });
    await new Promise((resolve) => process.nextTick(resolve));
    const resetClient = bridge.clients()['acct-1'];

    await bridge._onRestartAccountSync(
      account({ imap_host: 'outlook.office365.com', graph_send: true })
    );
    expect(bridge.clients()['acct-1']).toBe(resetClient);

    finishReset();
    await resetting;
    expect(bridge.clients()['acct-1']).not.toBe(resetClient);
  });

  it('settles local waits for the exiting client using the persisted task status', async function () {
    const other = account({}).clone();
    other.id = 'acct-2';
    accounts.push(other);
    await bridge.ensureClients();
    const first = bridge.clients()['acct-1'];
    for (const client of Object.values(bridge.clients())) {
      Object.defineProperty(client, 'spawned', { value: true });
      spyOn(client, 'sendMessage');
      client.emit('ready');
    }
    const makeTask = (accountId: string) =>
      new ChangeStarredTask({
        accountId,
        starred: true,
        threadIds: ['synthetic'],
        canBeUndone: false,
      });
    const lost = makeTask('acct-1');
    const committed = makeTask('acct-1');
    const interrupted = makeTask('acct-1');
    const otherTask = makeTask(other.id);
    const saved = committed.clone();
    saved.status = 'remote';
    spyOn(DatabaseStore, 'findBy').andCallFake(async (_model, { id, accountId }) => {
      expect(accountId).toBe('acct-1');
      if (id === committed.id) return saved;
      if (id === interrupted.id) return interrupted;
      return null;
    });
    const outcomes = {};
    for (const [name, task] of Object.entries({ lost, committed, interrupted, otherTask })) {
      if (name === 'lost') {
        bridge._onQueueTask(task);
        TaskQueue.waitForPerformLocal(task).then(
          (row) => (outcomes[name] = row),
          (error) => (outcomes[name] = error.code)
        );
      } else {
        TaskQueue.queueAndWaitForLocal(task).then(
          (row) => (outcomes[name] = row),
          (error) => (outcomes[name] = error.code)
        );
      }
    }
    // The checked queue is only wired in the main window outside spec mode.
    for (const task of [committed, interrupted, otherTask]) bridge._onQueueTask(task);
    first.emit('close', { code: null, error: null, signal: 'SIGTERM' });
    await new Promise((resolve) => setImmediate(resolve));

    expect(outcomes).toEqual({
      lost: 'task-lost',
      committed: saved,
      interrupted: 'task-unconfirmed',
    });
    expect((bridge.clients()[other.id].sendMessage as jasmine.Spy).calls.length).toBe(1);
    expect(await TaskQueue.waitForPerformLocal(lost).catch((error) => error.code)).toBe(
      'task-lost'
    );
    Actions.taskLocalResult(other.id, otherTask.id, 'account-unavailable');
  });

  it('refuses tasks queued by exit listeners while the account has no active process', async function () {
    await bridge.ensureClients();
    const client = bridge.clients()['acct-1'];
    Object.defineProperty(client, 'spawned', { value: true });
    const send = spyOn(client, 'sendMessage');
    const task = new ChangeStarredTask({
      accountId: 'acct-1',
      starred: true,
      threadIds: ['synthetic'],
      canBeUndone: false,
    });
    let outcome: string;
    const unlisten = Actions.mailsyncProcessExited.listen(() => {
      TaskQueue.queueAndWaitForLocal(task).catch((error) => (outcome = error.code));
      bridge._onQueueTask(task, { requireLocalAck: true });
    });
    client.emit('close', { code: null, error: null, signal: 'SIGTERM' });
    unlisten();
    await new Promise((resolve) => setImmediate(resolve));

    expect(send).not.toHaveBeenCalled();
    expect(outcome).toBe('account-unavailable');
  });

  it('settles an unsent draft when its starting child closes without replaying the send', async function () {
    await bridge.ensureClients();
    const client = bridge.clients()['acct-1'];
    Object.defineProperty(client, 'spawned', { value: true });
    spyOn(client, 'sendMessage');
    const find = spyOn(DatabaseStore, 'findBy').andReturn(Promise.resolve(null));
    spyOn(AccountStore, 'accountForEmail').andReturn(accounts[0]);
    const task = new SendDraftTask({
      draft: new Message({
        accountId: 'acct-1',
        from: [new Contact({ email: accounts[0].emailAddress })],
      }),
    });
    const local = TaskQueue.waitForPerformLocal(task).catch((error) => error.code);
    const remote = TaskQueue.waitForPerformRemote(task).catch((error) => error.code);
    bridge._onQueueTask(task);
    await bridge.forceRelaunchClient(accounts[0]);
    expect(client.kill).toHaveBeenCalled();
    const replacement = bridge.clients()['acct-1'];
    const send = spyOn(replacement, 'sendMessage');
    client.emit('close', { code: null, error: null, signal: 'SIGTERM' });
    expect(await Promise.all([local, remote])).toEqual(['task-lost', 'task-lost']);
    expect(find).not.toHaveBeenCalled();

    replacement.emit('ready');
    expect(send).not.toHaveBeenCalled();
  });

  it('settles remote-only waits for lost and terminal tasks while a persisted task resumes', async function () {
    await bridge.ensureClients();
    const first = bridge.clients()['acct-1'];
    Object.defineProperty(first, 'spawned', { value: true });
    const send = spyOn(first, 'sendMessage');
    first.emit('ready');
    const makeTask = () =>
      new ChangeStarredTask({ accountId: 'acct-1', threadIds: ['synthetic'], starred: true });
    const lost = makeTask();
    const pending = makeTask();
    const cancelled = makeTask();
    const terminal = makeTask();
    const saved = pending.clone();
    saved.status = 'remote';
    const stopped = cancelled.clone();
    stopped.status = 'cancelled';
    const complete = terminal.clone();
    complete.status = 'complete';
    spyOn(DatabaseStore, 'findBy').andCallFake(async (_model, { id }) => {
      if (id === pending.id) return saved;
      if (id === cancelled.id) return stopped;
      if (id === terminal.id) return complete;
      return null;
    });

    const outcomes = {};
    for (const [name, task] of Object.entries({ lost, pending, cancelled, terminal })) {
      TaskQueue.waitForPerformRemote(task).then(
        (row) => (outcomes[name] = row.status),
        (error) => (outcomes[name] = error.code)
      );
      bridge._onQueueTask(task);
    }
    first.emit('close', { code: null, error: null, signal: 'SIGTERM' });
    await new Promise((resolve) => setImmediate(resolve));
    expect(outcomes).toEqual({ lost: 'task-lost', cancelled: 'cancelled', terminal: 'complete' });

    await bridge.ensureClients();
    const replacement = bridge.clients()['acct-1'];
    const replacementSend = spyOn(replacement, 'sendMessage');
    replacement.emit('ready');
    expect(outcomes['pending']).toBeUndefined();
    expect(send.calls.length).toBe(4);
    expect(replacementSend).not.toHaveBeenCalled();

    const finished = saved.clone();
    finished.status = 'complete';
    TaskQueue._onQueueChangedDebounced([...TaskQueue.allTasks(), finished]);
    await new Promise((resolve) => require('timers').setTimeout(resolve, 160));
    expect(outcomes['pending']).toBe('complete');
    expect(replacementSend).not.toHaveBeenCalled();
  });

  it('reads a terminal row on exit after the engine already acknowledged the remote phase', async function () {
    await bridge.ensureClients();
    const client = bridge.clients()['acct-1'];
    Object.defineProperty(client, 'spawned', { value: true });
    const send = spyOn(client, 'sendMessage');
    client.emit('ready');
    const task = new ChangeStarredTask({
      accountId: 'acct-1',
      threadIds: ['synthetic'],
      starred: true,
    });
    let outcome: string;
    TaskQueue.waitForPerformRemote(task).then(
      (row) => (outcome = row.status),
      (error) => (outcome = error.code)
    );
    bridge._onQueueTask(task);

    const acknowledged = task.clone();
    acknowledged.status = 'remote';
    client.emit('deltas', [
      JSON.stringify({
        type: 'persist',
        modelClass: 'Task',
        modelJSONs: [acknowledged.toJSON()],
      }),
    ]);
    const stored = task.clone();
    stored.status = 'cancelled';
    spyOn(DatabaseStore, 'findAll').andCallFake(async (_model, { accountId, id }) => {
      expect(accountId).toBe(task.accountId);
      expect(id).toContain(task.id);
      return [stored];
    });

    client.emit('close', { code: null, error: null, signal: 'SIGTERM' });
    await new Promise((resolve) => setImmediate(resolve));
    expect(outcome).toBe('cancelled');
    expect(send.calls.length).toBe(1);
  });

  describe('isResettingCache', function () {
    let endReset: (error?: Error) => void;

    beforeEach(function () {
      spyOn(AppEnv, 'showErrorDialog');
      spyOn(IdentityStore, 'identity').andReturn(null);
      spyOn(MailsyncProcess.prototype, 'resetCache').andCallFake(
        () =>
          new Promise<void>((resolve, reject) => {
            endReset = (error) => (error ? reject(error) : resolve());
          })
      );
    });

    [undefined, new Error('reset failed')].forEach((error) => {
      const ending = error ? 'fails' : 'finishes';

      it(`is true at once, and false by the time listeners hear the reset ${ending}`, async function () {
        const heard: boolean[] = [];
        const unlisten = Actions.mailsyncProcessExited.listen(() =>
          heard.push(bridge.isResettingCache('acct-1'))
        );
        const resetting = bridge.resetCacheForAccount(accounts[0]);
        expect(bridge.isResettingCache('acct-1')).toBe(true);
        expect(bridge.isResettingCache('acct-2')).toBe(false);
        await new Promise((resolve) => process.nextTick(resolve));
        expect(bridge.isResettingCache('acct-1')).toBe(true);

        endReset(error);
        await resetting;
        unlisten();
        expect(heard).toEqual([false]);
      });
    });
  });
});

describe('MailsyncBridge', function () {
  describe('ProcessSearchResult deltas', function () {
    it('dispatch each result instead of inflating a model', function () {
      const bridge = new MailsyncBridge();
      const received = spyOn(Actions, 'remoteSearchResultReceived');
      spyOn(ipcRenderer, 'send');
      spyOn(AppEnv, 'reportError');
      const first = { id: 's1', accountId: 'a1', done: false, threadIds: ['t1'], errors: [] };
      const second = { id: 's2', accountId: 'a1', done: true, threadIds: [], errors: [] };

      bridge._onIncomingMessages([
        JSON.stringify({
          type: 'persist',
          modelClass: 'ProcessSearchResult',
          modelJSONs: [first, second],
        }),
      ]);

      expect(received.calls.map((c) => c.args[0])).toEqual([first, second]);
      expect(ipcRenderer.send).not.toHaveBeenCalled();
      expect(AppEnv.reportError).not.toHaveBeenCalled();
    });
  });
});
