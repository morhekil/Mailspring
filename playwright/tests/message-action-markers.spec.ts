import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  clickSidebarFolder,
  closeApp,
  launchApp,
  openTestDB,
  prepareTestConfigDir,
  REPO_ROOT,
} from '../helpers';
import { waitForPopout } from '../markdown-helpers';

type Source = {
  id: string;
  threadId: string;
  replied?: boolean;
  forwarded?: boolean;
  redirected?: boolean;
};
type Action = 'Reply' | 'Reply All' | 'Forward' | 'Redirect';

function sources(configDir: string): Source[] {
  const db = openTestDB(configDir);
  try {
    return (
      db
        .prepare('SELECT data FROM Message WHERE headerMessageId IN (?, ?) ORDER BY date')
        .all('older-markers@example.test', 'newer-markers@example.test') as { data: string }[]
    ).map(({ data }) => JSON.parse(data));
  } finally {
    db.close();
  }
}

function sendResults(configDir: string) {
  const db = openTestDB(configDir);
  try {
    const rows = db
      .prepare(
        `SELECT json_extract(data, '$.error') AS error FROM Task WHERE status = 'complete'
         AND json_extract(data, '$.__cls') IN ('SendDraftTask', 'RedirectMessageTask')`
      )
      .all() as { error: string | null }[];
    return {
      succeeded: rows.filter(({ error }) => !error).length,
      rejected: rows.filter(({ error }) => error).length,
    };
  } finally {
    db.close();
  }
}

function markerState(configDir: string) {
  return sources(configDir).map((source) => [
    !!source.replied,
    !!source.forwarded,
    !!source.redirected,
  ]);
}

async function connectLoopback(page: Page) {
  await page.evaluate(async () => {
    const app = window as any;
    const { resourcePath } = app.AppEnv.getLoadSettings();
    const keyManager = require(`${resourcePath}/src/key-manager`).default;
    keyManager.insertAccountSecrets = async (account: any) => {
      const copy = account.clone();
      Object.assign(copy.settings, { imap_password: 'synthetic', smtp_password: 'synthetic' });
      return copy;
    };
    app.markerErrors = [];
    app.AppEnv.showErrorDialog = (message: string) => app.markerErrors.push(message);
    for (const account of app.$m.AccountStore.accounts()) {
      await app.AppEnv.mailsyncBridge.forceRelaunchClient(account);
    }
    // Draft IDs and send completion must come from the real loopback engine.
    delete process.env.PLAYWRIGHT;
  });
}

async function assertIsolation(app: ElectronApplication, configDir: string) {
  const state = await app.evaluate(({ app, BrowserWindow, crashReporter }) => {
    app.on('browser-window-created', (_event, win) => win.setFocusable(false));
    for (const win of BrowserWindow.getAllWindows()) win.setFocusable(false);
    return {
      executable: app.getPath('exe'),
      profile: app.getPath('userData'),
      crashes: app.getPath('crashDumps'),
      uploads: crashReporter.getUploadToServer(),
      windows: BrowserWindow.getAllWindows().map((win) => ({
        visible: win.isVisible(),
        focusable: win.isFocusable(),
      })),
    };
  });
  expect(state.profile).toBe(configDir);
  expect(state.crashes).toBe(path.join(configDir, 'Crashpad'));
  expect(state.uploads).toBe(false);
  expect(state.windows.length).toBeGreaterThan(0);
  expect(state.windows.every((win) => !win.visible && !win.focusable)).toBe(true);
  return state;
}

async function openAction(page: Page, source: Locator, action: Action) {
  if (await source.locator('.message-item-wrap.collapsed').count()) {
    await source.locator('.message-item-wrap.collapsed').click();
  }
  if (action === 'Reply') {
    await source.getByRole('button', { name: 'Reply', exact: true }).click();
  } else {
    await source.getByRole('button', { name: 'More options', exact: true }).click();
    await source.getByRole('menu').getByText(action, { exact: true }).click();
  }
  if (action === 'Redirect') {
    const dialog = page.getByRole('dialog', { name: 'Redirect message' });
    await expect(dialog).toBeVisible();
    return dialog;
  }
  const composer = page.locator('.composer-outer-wrap').last();
  await expect(composer.locator('[contenteditable="true"]').first()).toBeVisible();
  return composer;
}

async function assertMarkers(container: Locator, actions: string[]) {
  await expect(container.locator('.message-action-marker')).toHaveCount(actions.length);
  for (const action of actions) {
    await expect(container.getByRole('img', { name: action, exact: true })).toBeVisible();
  }
}

async function submitAction(compose: Locator, action: Action) {
  if (action === 'Redirect') {
    await compose
      .getByRole('textbox', { name: 'Redirect to', exact: true })
      .fill('redirect-target@example.test');
    await compose.getByRole('button', { name: 'Send redirect' }).click();
    return;
  }
  if (action === 'Forward') {
    const input = compose.locator('.to-field input');
    await input.fill('forward-target@example.test');
    await input.press('Comma');
  }
  await compose
    .locator('[contenteditable="true"]')
    .first()
    .pressSequentially(`${action} marker smoke.`);
  await compose.locator('.btn-send').click();
}

for (const scenario of [
  'rejected',
  'success',
  'scheduled',
  'send-and-archive',
  'cross-account',
  'forward-as-attachment',
  'removed-attachment',
]) {
  const rejectedOnly = scenario === 'rejected';
  test(
    rejectedOnly
      ? 'rejected draft-send and Redirect leave both originals unmarked'
      : scenario === 'success'
        ? 'successful actions mark only their original, accumulate and survive restart in both list modes'
        : `${scenario} delivery preserves the correct original markers after restart`,
    async ({}, testInfo) => {
      test.setTimeout(240_000);
      expect(process.env.MAILSPRING_E2E_BACKGROUND).toBe('1');
      const directory = testInfo.outputPath('loopback');
      fs.mkdirSync(directory, { recursive: true });
      const mail = () => JSON.parse(fs.readFileSync(path.join(directory, 'mail.json'), 'utf8'));
      const server = spawn(
        'python3',
        [
          path.join(REPO_ROOT, 'playwright/fixtures/message-action-markers-server.py'),
          directory,
          ...(scenario === 'cross-account' ? ['cross-account'] : []),
        ],
        {
          env: { ...process.env, PYTHONPATH: path.join(REPO_ROOT, 'mailsync/test') },
        }
      );
      server.stderr.pipe(fs.createWriteStream(path.join(directory, 'server.log')));
      const exited = new Promise<void>((resolve) => server.once('close', () => resolve()));
      let configDir = '';
      let electronApp: ElectronApplication | undefined;
      try {
        await expect.poll(() => fs.existsSync(path.join(directory, 'ports.json'))).toBe(true);
        const ports = JSON.parse(fs.readFileSync(path.join(directory, 'ports.json'), 'utf8'));
        configDir = prepareTestConfigDir({
          threadCount: 0,
          groupByConversation: false,
          accountCount: scenario === 'cross-account' ? 2 : 1,
        });
        const configFile = path.join(configDir, 'config.json');
        const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
        Object.assign(config['*'].accounts[0].settings, {
          imap_port: ports.imap,
          smtp_port: ports.smtp,
          imap_allow_insecure_ssl: false,
          smtp_allow_insecure_ssl: false,
        });
        if (scenario === 'cross-account') {
          Object.assign(config['*'].accounts[1].settings, {
            imap_port: ports.otherImap,
            smtp_port: ports.smtp,
            smtp_username: 'account1@example.test',
            imap_allow_insecure_ssl: false,
            smtp_allow_insecure_ssl: false,
          });
        }
        config['*'].addedToDock = true;
        config['*'].core.sending = {
          undoSend: 0,
          sounds: false,
          defaultSendType: scenario === 'send-and-archive' ? 'send-and-archive' : 'send',
          defaultReplyType: 'reply',
        };
        fs.writeFileSync(configFile, JSON.stringify(config));
        const launched = await launchApp(configDir);
        electronApp = launched.electronApp;
        let page = launched.mainWindow;
        let isolation = await assertIsolation(electronApp, configDir);
        await connectLoopback(page);
        await expect.poll(() => sources(configDir)).toHaveLength(2);
        const [older, newer] = sources(configDir);
        expect(older.threadId).toBe(newer.threadId);
        const row = () => page.locator(`[id="list-item-${older.id}"]`);
        await row().click();
        const cards = () =>
          page
            .locator('#message-list [role="listitem"]')
            .filter({ has: page.locator('.message-item-wrap:not(.draft)') });
        await expect(cards()).toHaveCount(2);
        const original = () => cards().first();
        const sibling = () => cards().nth(1);
        const flags: string[] = [];
        const proof: {
          file: string;
          caption: string;
          markers: boolean[][];
          smtpAccepted: number;
          feedback: string[];
        }[] = [];
        const capture = async (name: string, caption: string, surface = page) => {
          const file = `${name}.png`;
          await surface.screenshot({ path: testInfo.outputPath(file) });
          proof.push({
            file,
            caption,
            markers: markerState(configDir),
            smtpAccepted: mail().count,
            feedback: await page.evaluate(() => (window as any).markerErrors),
          });
          fs.writeFileSync(
            testInfo.outputPath('proof.json'),
            JSON.stringify(
              {
                test: testInfo.title,
                evidence:
                  'Real Mailsync draft persistence and loopback SMTP/IMAP; synthetic account and messages',
                isolation,
                screenshots: proof,
              },
              null,
              2
            )
          );
        };
        const restart = async () => {
          await electronApp!.close();
          electronApp = undefined;
          const restarted = await launchApp(configDir);
          electronApp = restarted.electronApp;
          page = restarted.mainWindow;
          isolation = await assertIsolation(electronApp, configDir);
          await connectLoopback(page);
        };
        await capture(
          'baseline',
          'Both original sibling messages before any action. Neither has a marker.'
        );
        const reject = async (action: Action) => {
          fs.writeFileSync(path.join(directory, 'reject'), '');
          if (action === 'Redirect' && flags.length)
            fs.writeFileSync(path.join(directory, 'delay-rejection'), '');
          await expect.poll(() => mail().rejecting).toBe(true);
          const sentCount = mail().count;
          const before = sendResults(configDir).rejected;
          const beforeFlags = markerState(configDir);
          const beforeErrors = await page.evaluate(() => (window as any).markerErrors.length);
          await page.evaluate(
            (type) => {
              const app = window as any;
              app.markerSendResult = new Promise((resolve) => {
                const unlisten = app.$m.Actions.queueTask.listen((task: any) => {
                  if (task.constructor.name !== type) return;
                  unlisten();
                  app.$m.TaskQueue.waitForPerformRemote(task).then(
                    (finished: any) =>
                      resolve({ id: finished.id, status: finished.status, error: finished.error }),
                    (error: any) =>
                      resolve({
                        id: task.id,
                        status: 'unconfirmed',
                        error: { key: error.code || error.message },
                      })
                  );
                });
              });
            },
            action === 'Redirect' ? 'RedirectMessageTask' : 'SendDraftTask'
          );
          const compose = await openAction(page, original(), action);
          await submitAction(compose, action);
          const result = await page.evaluate(() => (window as any).markerSendResult);
          expect(result).toMatchObject({
            status: 'complete',
            error: { key: 'send-failed', debuginfo: 'ErrorAuthentication' },
          });
          await expect.poll(() => sendResults(configDir).rejected).toBe(before + 1);
          await expect
            .poll(() => page.evaluate(() => (window as any).markerErrors.length))
            .toBeGreaterThan(beforeErrors);
          await assertMarkers(row(), flags);
          await assertMarkers(original(), flags);
          await assertMarkers(sibling(), []);
          expect(markerState(configDir)).toEqual(beforeFlags);
          expect(mail().count).toBe(sentCount);
          await capture(
            `rejected-${flags.length ? 'after-reply' : 'unmarked'}-${action.toLowerCase()}`,
            `SMTP rejects ${action}. The original retains ${flags.join(', ') || 'no markers'}; its sibling remains unmarked.`
          );
          if (action !== 'Redirect') {
            await expect(compose.locator('.btn-trash')).toBeVisible();
            await compose.locator('.btn-trash').click();
          }
          await expect(compose).toHaveCount(0);
          fs.rmSync(path.join(directory, 'reject'));
          fs.rmSync(path.join(directory, 'delay-rejection'), { force: true });
          await expect.poll(() => mail().rejecting).toBe(false);
        };
        if (rejectedOnly) {
          for (const action of ['Forward', 'Redirect'] as Action[]) await reject(action);
          return;
        }
        if (scenario === 'forward-as-attachment' || scenario === 'removed-attachment') {
          await electronApp.evaluate(({ Menu }) => {
            Menu.prototype.popup = function () {
              Object.assign(globalThis, { markerNativeMenu: this });
            };
          });
          await row().click({ button: 'right' });
          await expect
            .poll(() =>
              electronApp!.evaluate(() => {
                const menu = (globalThis as any).markerNativeMenu;
                return menu?.items.map((item: { label: string }) => item.label);
              })
            )
            .toContain('Forward as Attachment');
          await electronApp.evaluate(({ BrowserWindow }) => {
            const menu = (globalThis as any).markerNativeMenu;
            const item = menu.items.find(
              (item: { label: string }) => item.label === 'Forward as Attachment'
            );
            item.click({}, BrowserWindow.getAllWindows()[0], {});
          });
          const composerPage = await waitForPopout(electronApp, page);
          await composerPage.evaluate(() => {
            delete process.env.PLAYWRIGHT;
          });
          const composer = composerPage.locator('.composer-outer-wrap');
          const attachment = composer.locator('.attachments-area .file-upload');
          await expect(attachment).toContainText('Forwarded Message.eml');
          await capture(
            'attachment-prepared-composer',
            'The selected original is attached as Forwarded Message.eml in a hidden composer.',
            composerPage
          );
          const removed = scenario === 'removed-attachment';
          if (removed) {
            await attachment.locator('.file-action-icon:not(.quicklook)').click();
            await expect(attachment).toHaveCount(0);
            await capture(
              'attachment-removed-composer',
              'The original EML attachment is removed through the composer before sending.',
              composerPage
            );
          }
          fs.writeFileSync(path.join(directory, 'hold'), '');
          await submitAction(composer, 'Forward');
          await expect
            .poll(() => fs.existsSync(path.join(directory, 'submission-started')))
            .toBe(true);
          await assertMarkers(row(), []);
          await assertMarkers(original(), []);
          await capture(
            'attachment-pending',
            'Forward as Attachment is held before SMTP acknowledgement; the original remains unmarked.'
          );
          fs.rmSync(path.join(directory, 'hold'));
          await expect.poll(() => mail().count).toBe(1);
          await expect.poll(() => sendResults(configDir).succeeded).toBe(1);
          const expected = removed ? [] : ['Forwarded'];
          await assertMarkers(row(), expected);
          await assertMarkers(original(), expected);
          await assertMarkers(sibling(), []);
          expect(mail().attachedMessages).toEqual([
            removed
              ? []
              : [{ id: '<older-markers@example.test>', body: 'The older original message.\r\n' }],
          ]);
          await expect
            .poll(() => markerState(configDir))
            .toEqual([
              [false, !removed, false],
              [false, false, false],
            ]);
          await capture(
            `${scenario}-delivered`,
            removed
              ? 'The EML attachment was removed before sending. SMTP accepts the remaining message and neither original gets Forwarded.'
              : 'SMTP accepts Forward as Attachment with the selected original EML. Only the older original gets Forwarded.'
          );
          await restart();
          await row().click();
          await assertMarkers(row(), expected);
          await assertMarkers(original(), expected);
          await assertMarkers(sibling(), []);
          expect(mail().count).toBe(1);
          await capture(
            `${scenario}-restarted`,
            'The saved marker state survives app and engine restart without duplicate delivery.'
          );
          return;
        }
        if (scenario !== 'success') {
          const action: Action = scenario === 'cross-account' ? 'Redirect' : 'Reply';
          const expected = scenario === 'cross-account' ? ['Redirected'] : ['Replied'];
          const composer = await openAction(page, original(), action);
          if (scenario === 'cross-account') {
            const from = composer.getByRole('combobox', { name: 'Send through', exact: true });
            await from.selectOption('mail2');
            await expect(from).toHaveValue('mail2');
            await capture(
              'cross-account-from-switched',
              'Redirect sends through account2 while retaining the original message in account1. No marker before submission.'
            );
          }
          if (scenario === 'scheduled') {
            await composer
              .locator('[contenteditable="true"]')
              .first()
              .pressSequentially('Scheduled marker smoke.');
            await composer.locator('.btn-send-later').click();
            const date = page.locator('.send-later-popover input');
            await date.fill('in 45 seconds');
            await date.press('Enter');
            await expect(composer.locator('.btn-send-later .at')).toBeVisible();
            await assertMarkers(row(), []);
            await assertMarkers(original(), []);
            await capture(
              'scheduled-before-restart',
              'Reply scheduled through Send Later. No delivery and no original markers yet.'
            );
            await restart();
            await row().click();
            await assertMarkers(row(), []);
            await capture(
              'scheduled-after-restart',
              'The scheduled draft survived app and engine restart without marking its original before delivery.'
            );
          } else {
            await submitAction(composer, action);
          }
          await expect.poll(() => mail().count, { timeout: 90_000 }).toBe(1);
          await expect.poll(() => sendResults(configDir).succeeded).toBe(1);
          if (scenario === 'send-and-archive') {
            await expect
              .poll(() => mail().originalFolders)
              .toEqual({
                INBOX: [],
                Archive: expect.arrayContaining([
                  '<older-markers@example.test>',
                  '<newer-markers@example.test>',
                ]),
              });
            await clickSidebarFolder(page, 'Archive');
          }
          await row().click();
          await assertMarkers(row(), expected);
          await assertMarkers(original(), expected);
          await assertMarkers(sibling(), []);
          await expect
            .poll(() => markerState(configDir))
            .toEqual([
              [scenario !== 'cross-account', false, scenario === 'cross-account'],
              [false, false, false],
            ]);
          expect(mail().senders).toEqual([
            scenario === 'cross-account' ? 'account2@example.test' : 'account1@example.test',
          ]);
          if (scenario === 'cross-account') {
            expect(fs.readFileSync(path.join(directory, 'submitted-0.eml'))).toEqual(
              fs.readFileSync(path.join(directory, 'older.eml'))
            );
          }
          await capture(
            `${scenario}-delivered`,
            `${scenario} ${action} accepted once. Only the original in account1 has ${expected[0]}.`
          );
          await restart();
          if (scenario === 'send-and-archive') await clickSidebarFolder(page, 'Archive');
          await row().click();
          await assertMarkers(row(), expected);
          await assertMarkers(original(), expected);
          await assertMarkers(sibling(), []);
          expect(mail().count).toBe(1);
          await capture(
            `${scenario}-restarted`,
            `${scenario} ${action} marker remains on the correct original after another app and engine restart, with no duplicate SMTP delivery.`
          );
          return;
        }
        for (const action of ['Reply', 'Reply All', 'Forward', 'Redirect'] as Action[]) {
          const surface = await openAction(page, original(), action);
          if (action === 'Redirect')
            await surface
              .getByRole('textbox', { name: 'Redirect to', exact: true })
              .press('Escape');
          else await surface.locator('.btn-trash').click();
          await expect(surface).toHaveCount(0);
          await assertMarkers(row(), flags);
          await assertMarkers(original(), flags);
          await assertMarkers(sibling(), []);
          const slug = action.toLowerCase().replace(/ /g, '-');
          await capture(
            `cancelled-${slug}`,
            `${action} cancelled before submission. Existing original markers stay unchanged.`
          );

          const compose = await openAction(page, original(), action);
          const acceptedBefore = mail().count;
          fs.writeFileSync(path.join(directory, 'hold'), '');
          fs.rmSync(path.join(directory, 'submission-started'), { force: true });
          await submitAction(compose, action);
          await expect
            .poll(() => fs.existsSync(path.join(directory, 'submission-started')))
            .toBe(true);
          await assertMarkers(row(), flags);
          await assertMarkers(original(), flags);
          await assertMarkers(sibling(), []);
          await capture(
            `pending-${slug}`,
            `${action} is held before SMTP acknowledgement. Existing original markers stay unchanged.`
          );
          fs.rmSync(path.join(directory, 'hold'));
          await expect.poll(() => mail().count).toBe(acceptedBefore + 1);
          await expect.poll(() => sendResults(configDir).succeeded).toBe(acceptedBefore + 1);
          const flag = action.startsWith('Reply')
            ? 'Replied'
            : action === 'Forward'
              ? 'Forwarded'
              : 'Redirected';
          if (!flags.includes(flag)) flags.push(flag);
          await assertMarkers(row(), flags);
          await assertMarkers(original(), flags);
          await assertMarkers(sibling(), []);
          await expect
            .poll(() => markerState(configDir))
            .toEqual([
              [true, flags.includes('Forwarded'), flags.includes('Redirected')],
              [false, false, false],
            ]);
          await capture(
            `successful-${slug}`,
            `${action} accepted by loopback SMTP. The older original has ${flags.join(', ')}; its sibling remains unmarked.`
          );
          if (action === 'Reply') {
            await reject('Forward');
            await reject('Redirect');
          }
        }
        await expect.poll(() => mail().count).toBe(4);
        expect(mail().recipients[0]).toEqual(['older@example.test']);
        expect(mail().recipients[1]).toEqual(
          expect.arrayContaining(['older@example.test', 'copy@example.test'])
        );
        expect(fs.readFileSync(path.join(directory, 'submitted-3.eml'))).toEqual(
          fs.readFileSync(path.join(directory, 'older.eml'))
        );

        await restart();
        await row().click();
        await assertMarkers(row(), flags);
        await assertMarkers(original(), flags);
        await assertMarkers(sibling(), []);
        await capture(
          'restarted',
          'A new app and engine process read all three original markers from the saved profile. The sibling is unmarked.'
        );
        for (const grouped of [false, true]) {
          await page.evaluate(
            (grouped) =>
              (window as any).AppEnv.config.set('core.reading.groupByConversation', grouped),
            grouped
          );
          await expect(
            page.locator(`[id="list-item-${grouped ? older.id : older.threadId}"]`)
          ).toHaveCount(0);
          const currentRow = page.locator(
            `[id="list-item-${grouped ? older.threadId : older.id}"]`
          );
          await currentRow.click();
          await assertMarkers(currentRow, flags);
          await assertMarkers(original(), flags);
          await assertMarkers(sibling(), []);
          await capture(
            `${grouped ? 'grouped' : 'individual'}-markers`,
            `${grouped ? 'Grouped conversation' : 'Individual message'} list after restart. The reader retains message-specific markers.`
          );
        }
      } finally {
        if (configDir && fs.existsSync(path.join(configDir, 'edgehill.db'))) {
          const db = openTestDB(configDir);
          try {
            fs.writeFileSync(
              testInfo.outputPath('task-state.json'),
              JSON.stringify(
                db
                  .prepare(
                    `SELECT id, status, json_extract(data, '$.__cls') AS type,
                      json_extract(data, '$.error') AS error,
                      json_extract(data, '$._performRemoteRan') AS started,
                      json_extract(data, '$.submitted') AS submitted
               FROM Task ORDER BY rowid`
                  )
                  .all(),
                null,
                2
              )
            );
          } finally {
            db.close();
          }
          fs.mkdirSync(testInfo.outputPath('app-logs'), { recursive: true });
          for (const name of fs.readdirSync(configDir).filter((name) => name.endsWith('.log'))) {
            fs.copyFileSync(path.join(configDir, name), testInfo.outputPath('app-logs', name));
          }
        }
        fs.writeFileSync(path.join(directory, 'stop'), '');
        await closeApp(electronApp, configDir);
        await exited;
      }
    }
  );
}
