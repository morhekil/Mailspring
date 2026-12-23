import fs from 'fs';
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

  beforeEach(() => {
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
});
