import { expect, test } from '@playwright/test';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { closeApp, launchApp, queryTasks } from '../helpers';
import type { QueuedTask } from '../renderer-types';

type StartupTrace = {
  pid: number;
  writes: string[];
  tasks: { id: string; file: string; local: string; remote: string }[];
  closed: boolean;
};

type SyncClient = {
  _proc: ChildProcessWithoutNullStreams;
  sync(): void;
  kill(): void;
  once(event: string, listener: () => void): void;
};

for (const closeDuringStartup of [false, true]) {
  test(`Mailsync ${closeDuringStartup ? 'closes during' : 'completes'} the startup handshake`, async ({}, testInfo) => {
    test.skip(process.platform === 'win32', 'Exercises POSIX child process termination');
    const { electronApp, mainWindow, configDir } = await launchApp();
    const trace = () => mainWindow.evaluate(() => (window as any).startupTrace as StartupTrace);

    try {
      await mainWindow.evaluate(async (closeDuringStartup) => {
        const app = window as any;
        const { AccountStore, TaskQueue } = app.$m;
        const bridge = app.AppEnv.mailsyncBridge;
        const { resourcePath } = app.AppEnv.getLoadSettings();
        const account = AccountStore.accounts()[0];
        const { MailsyncProcess } = require(`${resourcePath}/src/mailsync-process`) as {
          MailsyncProcess: { prototype: SyncClient };
        };
        const { GetMessageRFC2822Task } = require(
          `${resourcePath}/src/flux/tasks/get-message-rfc2822-task`
        );
        const keyManager = require(`${resourcePath}/src/key-manager`).default;
        keyManager.insertAccountSecrets = async (input: { clone(): { settings: object } }) => {
          const copy = input.clone();
          Object.assign(copy.settings, {
            imap_allow_insecure_ssl: false,
            smtp_allow_insecure_ssl: false,
            imap_password: 'synthetic',
            smtp_password: 'synthetic',
          });
          return copy;
        };
        const state: StartupTrace = { pid: 0, writes: [], tasks: [], closed: false };
        app.startupTrace = state;
        const queueExport = (name: string) => {
          const file = require('path').join(app.AppEnv.getConfigDirPath(), `${name}.eml`);
          const task: QueuedTask = new GetMessageRFC2822Task({
            accountId: account.id,
            messageId: 'message-000001',
            filepath: file,
          });
          const result = { id: task.id, file, local: 'pending', remote: 'pending' };
          state.tasks.push(result);
          TaskQueue.waitForPerformRemote(task).then(
            (row: { status: string }) => (result.remote = row.status),
            (error: Error & { code: string }) => (result.remote = error.code)
          );
          TaskQueue.queueAndWaitForLocal(task).then(
            (row: { status: string }) => (result.local = row.status),
            (error: Error & { code: string }) => (result.local = error.code)
          );
        };
        const old: SyncClient | undefined = bridge.clients()[account.id];
        const sync = MailsyncProcess.prototype.sync;
        let firstOutput: Promise<() => void> | undefined;
        MailsyncProcess.prototype.sync = function (this: SyncClient) {
          MailsyncProcess.prototype.sync = sync;
          sync.call(this);
          const child = this._proc;
          state.pid = child.pid ?? 0;
          // Hold the real child's first stdout read until the commands have been queued.
          child.stdout.pause();
          firstOutput = new Promise((resolve) => {
            const onOutput = () =>
              resolve(() => {
                child.stdout.off('readable', onOutput);
                child.stdout.resume();
              });
            child.stdout.on('readable', onOutput);
          });
          const write = child.stdin.write.bind(child.stdin);
          child.stdin.write = (chunk: string, ...args: unknown[]) => {
            for (const line of chunk.toString().trim().split('\n')) {
              const value = JSON.parse(line);
              state.writes.push(
                value?.task?.id ?? (value?.id === account.id ? 'account' : 'identity')
              );
            }
            return Reflect.apply(write, child.stdin, [chunk, ...args]);
          };
          this.once('close', () => (state.closed = true));
          this.once('ready', () => queueExport('after-ready'));
        };
        try {
          await bridge.forceRelaunchClient(account);
        } finally {
          MailsyncProcess.prototype.sync = sync;
        }
        if (old?._proc && !old._proc.killed) old.kill();
        const client: SyncClient = bridge.clients()[account.id];
        const resumeOutput = await firstOutput;
        if (!resumeOutput || !client._proc.stdout.readableLength)
          throw new Error('Mailsync produced no startup output');
        queueExport('before-ready-first');
        queueExport('before-ready-second');
        if (closeDuringStartup) client.kill();
        resumeOutput();
      }, closeDuringStartup);

      expect((await trace()).pid).toBeGreaterThan(0);
      if (closeDuringStartup) {
        await expect.poll(async () => (await trace()).closed).toBe(true);
        await expect
          .poll(async () => (await trace()).tasks.map(({ local, remote }) => [local, remote]))
          .toEqual([
            ['task-lost', 'task-lost'],
            ['task-lost', 'task-lost'],
          ]);
        const { tasks, writes } = await trace();
        expect(writes).toEqual([]);
        expect(
          queryTasks(configDir).filter((task) => tasks.some(({ id }) => id === task.id))
        ).toEqual([]);
        expect(tasks.some(({ file }) => existsSync(file))).toBe(false);
      } else {
        await expect
          .poll(async () => (await trace()).tasks.map((item) => item.local))
          .toEqual(['remote', 'remote', 'remote']);
        await mainWindow.evaluate(() => {
          const { $m, AppEnv } = window as any;
          AppEnv.mailsyncBridge.clients()[$m.AccountStore.accounts()[0].id].kill();
        });
        await expect.poll(async () => (await trace()).closed).toBe(true);
        const { tasks, writes } = await trace();
        expect(writes).toEqual(['account', 'identity', ...tasks.map(({ id }) => id)]);
        const rows = queryTasks(configDir);
        for (const { id } of tasks) {
          expect(rows.filter((task) => task.id === id).map((task) => task.status)).toEqual([
            'remote',
          ]);
        }
        expect(tasks.map(({ remote }) => remote)).toEqual(['pending', 'pending', 'pending']);
        expect(tasks.some(({ file }) => existsSync(file))).toBe(false);
      }
    } finally {
      try {
        const state = await trace();
        if (state) {
          const rows = queryTasks(configDir)
            .filter((row) => state.tasks.some(({ id }) => id === row.id))
            .map(({ id, status }) => ({ id, status }));
          await testInfo.attach('startup-trace', {
            body: JSON.stringify({
              ...state,
              rows,
              files: state.tasks.filter(({ file }) => existsSync(file)).map(({ file }) => file),
            }),
            contentType: 'application/json',
          });
        }
      } finally {
        await closeApp(electronApp, configDir);
      }
    }
  });
}
