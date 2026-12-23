import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { closeApp, launchApp, openTestDB, openThread, REPO_ROOT } from '../helpers';
import { deliverFile, markdownEditor, profile, waitForPopout } from '../markdown-helpers';
import type { QueuedTask } from '../renderer-types';

type Account = { id: string; settings: Record<string, unknown>; clone(): Account };
type Client = {
  _proc?: ChildProcessWithoutNullStreams;
  _startupMessages: string[] | null;
  sync(): void;
};
type DraftFile = { filename: string };
type DraftSession = {
  changes: { commit(): Promise<void> };
  draft(): { files: DraftFile[] };
};
type Command = { task?: QueuedTask & { source?: string } };
type Trace = { queued: string[]; written: string[]; archives: string[] };
type Interruption = 'lost' | 'unconfirmed' | 'pre-acceptance' | 'post-acceptance';
type Bridge = {
  clients(): Record<string, Client>;
  forceRelaunchClient(account: Account): Promise<void>;
  sendMessageToAccount(id: string, command: Command): void;
};
declare const window: Window & {
  AppEnv: {
    getLoadSettings(): { resourcePath: string };
    getWindowProps(): { headerMessageId: string; errorMessage?: string };
    mailsyncBridge: Bridge;
    showErrorDialog(message: string): void;
  };
  $m: {
    AccountStore: { accounts(): Account[] };
    AttachmentStore: { pathForFile(file: DraftFile): string };
    DraftStore: {
      sessionForClientId(id: string): Promise<DraftSession>;
      isSendingDraft(id: string): boolean;
    };
  };
  sendTrace: Trace;
  sendFeedback?: string;
  interruptedChild?: ChildProcessWithoutNullStreams;
};

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

async function useRealDraftSaves(page: Page) {
  await page.evaluate(() => {
    // This renderer has a real engine, so draft creation must use the ID it saves.
    delete process.env.PLAYWRIGHT;
  });
}

async function pid(page: Page, ready: boolean) {
  return page.evaluate((ready) => {
    const app = window;
    const client = app.AppEnv.mailsyncBridge.clients()[app.$m.AccountStore.accounts()[0].id];
    if (ready && client?._startupMessages !== null) return 0;
    return client?._proc?.pid ?? 0;
  }, ready);
}

async function armFault(page: Page, mode: Interruption) {
  await page.evaluate(async (mode) => {
    const app = window;
    const bridge = app.AppEnv.mailsyncBridge;
    const account = app.$m.AccountStore.accounts()[0];
    const { resourcePath } = app.AppEnv.getLoadSettings();
    const { MailsyncProcess } = require(`${resourcePath}/src/mailsync-process`) as {
      MailsyncProcess: { prototype: Client };
    };
    const trace: Trace = { queued: [], written: [], archives: [] };
    app.sendTrace = trace;
    const sync = MailsyncProcess.prototype.sync;
    const watch = (child: ChildProcessWithoutNullStreams) => {
      const write = child.stdin.write.bind(child.stdin);
      child.stdin.write = (chunk: unknown, ...args: unknown[]) => {
        const lines = String(chunk).trim().split('\n');
        for (const line of lines) {
          const command = JSON.parse(line) as { task?: { id: string; __cls: string } };
          if (command.task?.__cls === 'SendDraftTask') trace.written.push(command.task.id);
        }
        return Reflect.apply(write, child.stdin, [chunk, ...args]) as boolean;
      };
    };
    if (mode === 'lost') {
      MailsyncProcess.prototype.sync = function (this: Client) {
        MailsyncProcess.prototype.sync = sync;
        sync.call(this);
        if (!this._proc) throw new Error('Missing Mailsync child');
        this._proc.stdout.pause();
        app.interruptedChild = this._proc;
        watch(this._proc);
      };
      await bridge.forceRelaunchClient(account);
    } else if (mode !== 'unconfirmed') {
      const child = bridge.clients()[account.id]._proc;
      if (!child) throw new Error('Missing Mailsync child');
      app.interruptedChild = child;
      watch(child);
    }
    const send = bridge.sendMessageToAccount.bind(bridge);
    bridge.sendMessageToAccount = (id, command) => {
      if (command.task?.source === 'Send and Archive') trace.archives.push(command.task.id);
      if (command.task?.constructor.name === 'SendDraftTask') {
        trace.queued.push(command.task.id);
        if (mode === 'unconfirmed' && trace.queued.length === 1) {
          const child = bridge.clients()[id]._proc;
          if (!child?.pid) throw new Error('Missing Mailsync child');
          process.kill(child.pid, 'SIGSTOP');
          app.interruptedChild = child;
          watch(child);
        }
      }
      send(id, command);
    };
  }, mode);
}

for (const [action, mode] of [
  ['Send', 'reply'],
  ['Send', 'lost'],
  ['Send', 'unconfirmed'],
  ['Send', 'pre-acceptance'],
  ['Send', 'post-acceptance'],
  ['Send and Archive', 'lost'],
  ['Send and Archive', 'unconfirmed'],
] as const) {
  const title =
    mode === 'reply'
      ? 'files a delivered reply alongside the original in Inbox'
      : `immediate ${action} keeps the draft when submission is ${mode}`;
  test(title, async ({}, testInfo) => {
    const archive = action === 'Send and Archive';
    const reply = archive || mode === 'reply';
    test.skip(process.platform === 'win32', 'Requires POSIX child process signals');
    test.setTimeout(90_000);
    const directory = testInfo.outputPath('loopback');
    fs.mkdirSync(directory, { recursive: true });
    const server = spawn(
      'python3',
      [
        path.join(REPO_ROOT, 'playwright/fixtures/immediate-send-server.py'),
        directory,
        mode,
        ...(reply ? ['seed-inbox'] : []),
      ],
      {
        env: { ...process.env, PYTHONPATH: path.join(REPO_ROOT, 'mailsync/test') },
      }
    );
    server.stderr.pipe(fs.createWriteStream(path.join(directory, 'server.log')));
    const serverExited = new Promise<void>((resolve) => server.once('close', () => resolve()));
    let configDir = '';
    let electronApp: Awaited<ReturnType<typeof launchApp>>['electronApp'] | undefined;
    try {
      const portsFile = path.join(directory, 'ports.json');
      await expect.poll(() => fs.existsSync(portsFile)).toBe(true);
      const ports = readJson<{ imap: number; smtp: number }>(portsFile);
      const mailFile = path.join(directory, 'mail.json');
      const mail = () =>
        readJson<{
          attempts: number;
          smtp: { id: string; subject: string; files: Record<string, string> }[];
          sent: string[];
          inbox: boolean;
          archived: boolean;
        }>(mailFile);
      configDir = profile(
        (core: { sending?: { undoSend: number; sounds: boolean; defaultSendType: string } }) => {
          core.sending = {
            undoSend: 0,
            sounds: false,
            defaultSendType: archive ? 'send-and-archive' : 'send',
          };
        },
        { threadCount: 0 }
      );
      const configFile = path.join(configDir, 'config.json');
      const config = readJson<{ '*': { accounts: Account[]; addedToDock?: boolean } }>(configFile);
      Object.assign(config['*'].accounts[0].settings, {
        imap_port: ports.imap,
        smtp_port: ports.smtp,
        imap_allow_insecure_ssl: false,
        smtp_allow_insecure_ssl: false,
      });
      config['*'].addedToDock = true;
      fs.writeFileSync(configFile, JSON.stringify(config));
      const app = await launchApp(configDir);
      electronApp = app.electronApp;
      const main = app.mainWindow;
      await main.evaluate(async () => {
        const app = window;
        const { resourcePath } = app.AppEnv.getLoadSettings();
        const keyManager = (
          require(`${resourcePath}/src/key-manager`) as {
            default: { insertAccountSecrets(account: Account): Promise<Account> };
          }
        ).default;
        keyManager.insertAccountSecrets = async (account) => {
          const copy = account.clone();
          Object.assign(copy.settings, { imap_password: 'synthetic', smtp_password: 'synthetic' });
          return copy;
        };
        await app.AppEnv.mailsyncBridge.forceRelaunchClient(app.$m.AccountStore.accounts()[0]);
      });
      await expect.poll(() => pid(main, true)).toBeGreaterThan(0);

      await useRealDraftSaves(main);
      if (reply) {
        await openThread(main);
        await main.keyboard.press('r');
        await main.locator('.show-popout').click();
      } else {
        await main.locator('.item-compose').click();
      }
      const composer = await waitForPopout(electronApp, main);
      await useRealDraftSaves(composer);
      await composer.evaluate(() => {
        const app = window;
        app.AppEnv.showErrorDialog = (message) => {
          app.sendFeedback = message;
        };
      });
      const subject = reply ? 'Re: Send and Archive smoke' : 'Immediate Send smoke';
      const recipient = reply ? 'sender@example.test' : 'account1@example.test';
      if (!reply) {
        const to = composer.locator('.composer-participant-field.to-field');
        await to.locator('input').fill(recipient);
        await to.locator('input').press('Comma');
        await expect(to.locator('.token')).toHaveCount(1);
        await composer.locator('.composer-subject input').pressSequentially(subject);
      }
      const editor = markdownEditor(composer);
      await editor.pressSequentially('Synthetic message body.');
      const filename = 'note.txt';
      const contents = 'Synthetic attachment bytes';
      const file = path.join(directory, filename);
      fs.writeFileSync(file, contents);
      await deliverFile(editor, 'drop', file);
      await expect(composer.getByText(filename, { exact: true })).toBeVisible();
      const saved = await composer.evaluate(async () => {
        const app = window;
        const id = app.AppEnv.getWindowProps().headerMessageId;
        const session = await app.$m.DraftStore.sessionForClientId(id);
        await session.changes.commit();
        return { id, file: app.$m.AttachmentStore.pathForFile(session.draft().files[0]) };
      });
      const persistedDraft = () => {
        const db = openTestDB(configDir);
        try {
          return db
            .prepare(
              "SELECT subject, json_extract(data, '$.to[0].email') AS recipient FROM Message WHERE draft = 1 AND headerMessageId = ?"
            )
            .get(saved.id);
        } finally {
          db.close();
        }
      };
      await expect.poll(persistedDraft).toEqual({ subject, recipient });
      const send = composer.locator(`.btn-send [title="${action}"]`);
      if (mode === 'reply') {
        await send.click();
        await expect
          .poll(() => mail(), { timeout: 30000 })
          .toMatchObject({
            attempts: 1,
            inbox: true,
            inboxIds: expect.arrayContaining([`<${saved.id}>`]),
            sent: [],
          });
        expect(mail().smtp).toHaveLength(1);
        return;
      }
      const trace = () => main.evaluate(() => window.sendTrace);
      const inRemotePhase = mode === 'pre-acceptance' || mode === 'post-acceptance';

      const originalPid = await pid(main, true);
      await armFault(main, mode);
      if (mode === 'lost') {
        await expect.poll(() => pid(main, false)).toBeGreaterThan(0);
        expect(await pid(main, true)).toBe(0);
      }
      await send.click();
      await expect.poll(async () => (await trace()).queued.length).toBe(1);
      const before = await trace();
      expect(before.written).toEqual(mode === 'lost' ? [] : before.queued);
      expect(before.archives).toEqual([]);
      const taskRow = () => {
        const db = openTestDB(configDir);
        try {
          return db
            .prepare(
              `SELECT status, json_extract(data, '$._performRemoteRan') AS started,
               json_extract(data, '$.error.key') AS error FROM Task WHERE id = ?`
            )
            .get(before.queued[0]);
        } finally {
          db.close();
        }
      };
      const messageId = `<${saved.id}>`;
      const remoteMail =
        mode === 'post-acceptance'
          ? {
              attempts: 1,
              smtp: [{ id: messageId, subject, files: { [filename]: contents } }],
              sent: [messageId],
            }
          : { attempts: 1, smtp: [], sent: [] };
      const expectedMail = { ...remoteMail, inbox: false, archived: false };
      if (inRemotePhase) {
        await expect.poll(() => fs.existsSync(path.join(directory, 'delivery-paused'))).toBe(true);
        await expect.poll(taskRow).toEqual({ status: 'remote', started: 1, error: null });
        await expect.poll(mail).toEqual(expectedMail);
        await expect.poll(() => composer.isClosed()).toBe(true);
      } else {
        await expect(editor).toHaveAttribute('contenteditable', 'false');
        await expect
          .poll(() => composer.evaluate((id) => window.$m.DraftStore.isSendingDraft(id), saved.id))
          .toBe(true);
      }
      const interruptedPid = await pid(main, false);
      expect(interruptedPid).toBeGreaterThan(0);
      expect(interruptedPid === originalPid).toBe(mode !== 'lost');

      await main.evaluate(async (mode) => {
        const app = window;
        const child = app.interruptedChild;
        if (!child) throw new Error('Missing interrupted Mailsync process');
        if (mode !== 'lost') {
          await app.AppEnv.mailsyncBridge.forceRelaunchClient(app.$m.AccountStore.accounts()[0]);
        }
        child.stdout.resume();
        if (!child.kill('SIGKILL')) throw new Error('Could not terminate interrupted Mailsync');
      }, mode);
      if (inRemotePhase) {
        await expect.poll(taskRow).toEqual({
          status: 'complete',
          started: 1,
          error: 'send-delivery-uncertain',
        });
        const restored = await waitForPopout(electronApp, main);
        expect(
          await restored.evaluate(() => window.AppEnv.getWindowProps().errorMessage)
        ).toContain('Check Sent before trying again');
        await expect(markdownEditor(restored)).toHaveAttribute('contenteditable', 'true');
        await expect(markdownEditor(restored)).toContainText('Synthetic message body.');
        await expect(restored.getByText(filename, { exact: true })).toBeVisible();
        expect(fs.readFileSync(saved.file, 'utf8')).toBe(contents);
        expect(persistedDraft()).toEqual({ subject, recipient: 'account1@example.test' });
        expect(await trace()).toEqual(before);
        expect(mail()).toEqual(expectedMail);
        await testInfo.attach('send-trace', {
          body: JSON.stringify({ before, after: await trace(), terminal: taskRow(), mail: mail() }),
          contentType: 'application/json',
        });
        return;
      }
      await expect
        .poll(() => composer.evaluate(() => window.sendFeedback))
        .toContain(
          mode === 'lost' ? 'This message was not sent' : 'Check Sent before trying again'
        );
      await expect(editor).toHaveAttribute('contenteditable', 'true');
      expect(
        await composer.evaluate((id) => window.$m.DraftStore.isSendingDraft(id), saved.id)
      ).toBe(false);
      await expect(editor).toContainText('Synthetic message body.');
      await expect(composer.getByText(filename, { exact: true })).toBeVisible();
      expect(fs.readFileSync(saved.file, 'utf8')).toBe(contents);
      expect(persistedDraft()).toBeTruthy();
      await expect
        .poll(async () => {
          const current = await pid(main, true);
          return current > 0 && current !== interruptedPid;
        })
        .toBe(true);
      expect(taskRow()).toBeUndefined();
      expect(await trace()).toEqual(before);
      expect(mail()).toEqual({ attempts: 0, smtp: [], sent: [], inbox: archive, archived: false });

      if (mode === 'lost') {
        await send.click();
        await expect.poll(async () => (await trace()).queued.length).toBe(2);
        await expect.poll(() => composer.isClosed()).toBe(true);
        await expect.poll(() => mail().sent.length).toBe(1);
        const { attempts, smtp, sent } = mail();
        expect(attempts).toBe(1);
        expect(smtp).toEqual([{ id: sent[0], subject, files: { [filename]: contents } }]);
        await expect.poll(persistedDraft).toBeUndefined();
        await expect.poll(() => fs.existsSync(saved.file)).toBe(false);
        if (archive) {
          await expect.poll(() => mail().archived).toBe(true);
          expect(mail().inbox).toBe(false);
          expect((await trace()).archives).toHaveLength(1);
        }
      }
      await testInfo.attach('send-trace', {
        body: JSON.stringify({ before, after: await trace(), mail: mail() }),
        contentType: 'application/json',
      });
    } finally {
      if (electronApp) {
        for (const page of electronApp.windows()) {
          await page.evaluate(() => window.interruptedChild?.kill('SIGKILL')).catch(() => {});
        }
      }
      try {
        const quitLog = path.join(directory, 'quit.jsonl');
        const electronProcess = electronApp?.process();
        await electronApp?.evaluate(({ app, BrowserWindow }, file) => {
          const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs');
          app.on('before-quit', () => {
            const windows = BrowserWindow.getAllWindows().map((win) => win.id);
            fs.appendFileSync(file, `${JSON.stringify(windows)}\n`);
          });
        }, quitLog);
        await closeApp(electronApp, configDir);
        if (electronProcess) {
          expect(electronProcess).toMatchObject({ exitCode: 0, signalCode: null });
          const attempts = fs.readFileSync(quitLog, 'utf8').trim().split('\n');
          expect(attempts.filter((attempt) => attempt !== '[]')).toHaveLength(1);
        }
      } finally {
        fs.writeFileSync(path.join(directory, 'stop'), '');
        await serverExited;
      }
    }
  });
}
