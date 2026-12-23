import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AccountStore,
  CategoryStore,
  DatabaseStore,
  Folder,
  Message,
  Task,
  TaskQueue,
  Thread,
} from 'mailspring-exports';
import { TaskLocalError } from '../../src/flux/stores/task-queue';
import { moveBetweenAccounts } from '../../src/services/move-between-accounts';

const source = new Folder({
  id: 'inbox-source',
  accountId: 'source',
  role: 'inbox',
  path: 'INBOX',
});
const trash = new Folder({ id: 'trash-source', accountId: 'source', role: 'trash', path: 'Trash' });
const destination = new Folder({ id: 'target', accountId: 'destination', path: 'Clients/Travel' });
const message = new Message({
  id: 'selected',
  threadId: 'thread',
  accountId: 'source',
  date: new Date(),
  folders: [source],
});

function deferred() {
  let resolve: (value: Partial<Task> & { verified?: boolean }) => void;
  const promise = new Promise<Partial<Task>>((done) => (resolve = done));
  return { promise, resolve };
}

describe('moving mail between accounts', () => {
  let importStarted: ReturnType<typeof deferred>;
  let finishImport: ReturnType<typeof deferred>;
  let queued: Task[];
  let profile: string;

  beforeEach(() => {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'transfer-profile-'));
    spyOn(AppEnv, 'getConfigDirPath').andReturn(profile);
    queued = [];
    importStarted = deferred();
    finishImport = deferred();
    spyOn(AccountStore, 'accountForId').andCallFake((id) => ({ id }));
    spyOn(CategoryStore, 'getTrashCategory').andReturn(trash);
    spyOn(DatabaseStore, 'modelify').andReturn(Promise.resolve([message]));
    spyOn(DatabaseStore, 'findAll').andCallFake(() => {
      throw new Error('Do not expand the selected message to its thread');
    });
    spyOn(TaskQueue, 'queueAndWaitForLocal').andCallFake(async (task) => {
      queued.push(task);
      if (task.constructor.name === 'GetMessageRFC2822Task') {
        fs.writeFileSync(task.filepath, 'Subject: test\r\n\r\nbody\r\n');
      }
      task.status = Task.Status.Remote;
      return task;
    });
    spyOn(TaskQueue, 'waitForPerformRemote').andCallFake(async (task) => {
      if (task.constructor.name === 'ImportMessagesTask') {
        importStarted.resolve(task);
        return finishImport.promise;
      }
      return { ...task, status: Task.Status.Complete };
    });
  });

  afterEach(() => fs.rmSync(profile, { recursive: true, force: true }));

  it('cleans up only the selected source message after verified destination readback', async () => {
    const result = moveBetweenAccounts([Thread.forListItem(message)], destination, [source]);
    await importStarted.promise;
    expect(queued.map((task) => task.constructor.name)).toEqual([
      'GetMessageRFC2822Task',
      'ImportMessagesTask',
    ]);
    expect(queued[1].accountId).toBe('destination');
    finishImport.resolve({ status: Task.Status.Complete, verified: true });
    await result;
    expect(queued[2].toJSON().messageIds).toEqual(['selected']);
    expect(queued[2].accountId).toBe('source');
    expect(queued[2].toJSON().folder.id).toBe(trash.id);
  });

  it('keeps the source when the destination did not verify the message', async () => {
    const result = moveBetweenAccounts([Thread.forListItem(message)], destination, [source]);
    await importStarted.promise;
    finishImport.resolve({ status: Task.Status.Complete });
    let failure;
    try {
      await result;
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeDefined();
    expect(queued.length).toBe(2);
  });

  it('keeps the original and releases the transfer when the destination loses its local task', async () => {
    const failure = new TaskLocalError('task-lost');
    let interrupted = false;
    (TaskQueue.queueAndWaitForLocal as jasmine.Spy).andCallFake(async (task) => {
      queued.push(task);
      if (task.constructor.name === 'GetMessageRFC2822Task') {
        fs.writeFileSync(task.filepath, 'Subject: test\r\n\r\nbody\r\n');
      }
      if (task.constructor.name === 'ImportMessagesTask' && !interrupted) {
        interrupted = true;
        throw failure;
      }
      task.status = Task.Status.Remote;
      return task;
    });
    const move = () => moveBetweenAccounts([Thread.forListItem(message)], destination, [source]);

    expect(await move().catch((error) => error)).toBe(failure);
    expect(queued.map((task) => task.constructor.name)).toEqual([
      'GetMessageRFC2822Task',
      'ImportMessagesTask',
    ]);
    const stagedFile = queued[0].toJSON().filepath;
    expect(fs.existsSync(stagedFile)).toBe(false);

    const retry = move();
    await importStarted.promise;
    finishImport.resolve({ status: Task.Status.Complete, verified: true });
    await retry;
    expect(queued[4].constructor.name).toBe('ChangeFolderTask');
    expect(queued[4].accountId).toBe('source');
  });

  it('reuses the destination checkpoint when retrying a message after verified source cleanup fails', async () => {
    const second = new Message({ ...message.toJSON(), id: 'second', accountId: 'source' });
    let cleanupInterrupted = false;
    (DatabaseStore.modelify as jasmine.Spy).andCallFake((_type, ids) =>
      Promise.resolve([message, second].filter((item) => ids.includes(item.id)))
    );
    (TaskQueue.waitForPerformRemote as jasmine.Spy).andCallFake(async (task) => {
      if (task.constructor.name === 'ImportMessagesTask') {
        for (const item of task.toJSON().items) {
          if (item.checkpointPath && !fs.existsSync(item.checkpointPath)) {
            fs.writeFileSync(item.checkpointPath, 'Verified destination');
          }
        }
        return { ...task, status: Task.Status.Complete, verified: true };
      }
      if (task.constructor.name === 'ChangeFolderTask' && !cleanupInterrupted) {
        cleanupInterrupted = true;
        return { ...task, status: Task.Status.Complete, error: new Error('Interrupted') };
      }
      return { ...task, status: Task.Status.Complete };
    });

    const selection = [message, second].map((item) => Thread.forListItem(item));
    const failure = await moveBetweenAccounts(selection, destination, [source]).catch(
      (error) => error
    );
    expect(failure.message).toContain('could not move the original to Trash');
    const initialItems = queued[2].toJSON().items;
    expect(initialItems.every(({ checkpointPath }) => Boolean(checkpointPath))).toBe(true);
    if (!initialItems[0].checkpointPath) return;
    expect(fs.existsSync(initialItems[0].checkpointPath)).toBe(true);
    expect(initialItems[0].checkpointPath).not.toEqual(initialItems[1].checkpointPath);

    await moveBetweenAccounts([selection[0]], destination, [source]);
    const retryItem = queued[5].toJSON().items[0];
    expect(retryItem.filepath).not.toEqual(initialItems[0].filepath);
    expect(retryItem.checkpointPath).toEqual(initialItems[0].checkpointPath);
    expect(fs.existsSync(retryItem.checkpointPath)).toBe(false);
    expect(fs.existsSync(initialItems[1].checkpointPath)).toBe(true);
    expect(queued[6].toJSON().messageIds).toEqual(['selected']);
  });
});
