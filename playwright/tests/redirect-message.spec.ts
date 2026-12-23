import { expect, test, type Locator } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import type { Menu } from 'electron';
import { clickSidebarFolder, closeApp, launchApp, prepareTestConfigDir, threads } from '../helpers';

type ReaderWindow = typeof window & {
  AppEnv: { config: { set(key: string, value: string | boolean): void } };
};
type TestAccount = { id: string };
type CapturedTask = { status: string; toJSON(): { filepath: string; messageId: string } };

test('Redirect from a message row confirms and sends the original without a composer', async ({}, testInfo) => {
  const configDir = prepareTestConfigDir({
    accountCount: 2,
    threadCount: 7,
    groupByConversation: false,
  });
  const id = 'message-000001';
  const subject = 'Test conversation thread-000001';
  const body =
    "<P style='color: red'><strong>Original</strong><img src='cid:photo@example.test'></P>";
  const files = [
    {
      id: 'aabbphoto',
      filename: 'photo.png',
      contentType: 'image/png',
      contentId: 'photo@example.test',
    },
    { id: 'aabbnote', filename: 'note.txt', contentType: 'text/plain' },
  ].map((file) => ({ ...file, messageId: id, aid: 'mail1' }));
  const bytes = [
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6C3sAAAAASUVORK5CYII=',
      'base64'
    ),
    Buffer.from('Original attachment contents'),
  ];
  const filePath = (file: { id: string; filename: string; localFilename?: string }) =>
    path.join(
      configDir,
      'files',
      file.id.slice(0, 2),
      file.id.slice(2, 4),
      file.id,
      file.localFilename || file.filename
    );
  files.forEach((file, index) => {
    const originalPath = filePath(file);
    fs.mkdirSync(path.dirname(originalPath), { recursive: true });
    fs.writeFileSync(originalPath, bytes[index]);
  });

  const configPath = path.join(configDir, 'config.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  config['*'].accounts[1].autoaddress = { type: 'bcc', value: 'auto@example.test' };
  config['*'].accounts[1].aliases = ['Redirect Alias <alias@example.test>'];
  config['*'].accounts[1].defaultAlias = 'Redirect Alias <alias@example.test>';
  fs.writeFileSync(configPath, JSON.stringify(config));

  const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
  const source = db.prepare('SELECT data FROM Message WHERE id = ?').pluck();
  const sourceBody = db.prepare('SELECT value FROM MessageBody WHERE id = ?').pluck();
  const original = JSON.stringify({
    ...JSON.parse(source.get(id) as string),
    bcc: [{ email: 'private@example.test', name: 'Private recipient' }],
    files: files.map((file, index) => ({ ...file, size: bytes[index].length })),
  });
  db.prepare('UPDATE Message SET data = ? WHERE id = ?').run(original, id);
  db.prepare('UPDATE MessageBody SET value = ? WHERE id = ?').run(body, id);

  let electronApp: Awaited<ReturnType<typeof launchApp>>['electronApp'] | undefined;
  try {
    const { electronApp: app, mainWindow } = await launchApp(configDir);
    electronApp = app;
    await app.evaluate(({ Menu }) => {
      Menu.prototype.popup = function () {
        Object.assign(globalThis, { redirectMenu: this });
      };
    });
    const capturePath = path.join(configDir, 'redirect-send.json');
    const raw = 'From: author@example.test\r\nTo: reader@example.test\r\n\r\nOriginal\r\n';
    await mainWindow.evaluate(
      ({ output, raw, id }) => {
        const app = window as unknown as {
          AppEnv: {
            mailsyncBridge: {
              clients(): Record<
                string,
                {
                  account: TestAccount;
                  spawned: boolean;
                  kill(): void;
                  sendMessage(message: { type: string; task?: CapturedTask }): void;
                }
              >;
            };
          };
          $m: {
            AccountStore: { accountForId(id: string): TestAccount | undefined };
            TaskQueue: { _onQueueChangedDebounced(tasks: CapturedTask[]): void };
          };
        };
        const { AccountStore, TaskQueue } = app.$m;
        for (const aid of ['mail1', 'mail2']) {
          const account = AccountStore.accountForId(aid);
          if (!account) throw new Error('The synthetic account did not load');
          app.AppEnv.mailsyncBridge.clients()[aid] = {
            account,
            spawned: true,
            kill() {},
            sendMessage({ type, task }) {
              if (type !== 'queue-task' || !task) return;
              const data = task.toJSON();
              if (task.constructor.name === 'GetMessageRFC2822Task') {
                if (aid !== 'mail1' || data.messageId !== id) throw new Error('Wrong source');
                require('fs').writeFileSync(data.filepath, raw);
                task.status = 'complete';
              } else if (['SendDraftTask', 'RedirectMessageTask'].includes(task.constructor.name)) {
                require('fs').appendFileSync(output, JSON.stringify(data) + '\n');
                task.status = 'remote';
              } else return;
              TaskQueue._onQueueChangedDebounced([task]);
            },
          };
        }
      },
      { output: capturePath, raw, id }
    );

    await clickSidebarFolder(mainWindow, 'Inbox');
    const originalRow = mainWindow.locator(`#list-item-${id}`);
    await originalRow.click();
    const more = mainWindow.getByRole('button', { name: 'More message actions' });
    const dialog = mainWindow.getByRole('dialog', { name: 'Redirect message' });
    const selectRedirect = async () => {
      const opened = await app.evaluate(({ BrowserWindow }) => {
        const menus = globalThis as typeof globalThis & { redirectMenu?: Menu };
        const item = menus.redirectMenu?.items.find((entry) => entry.label === 'Redirect');
        if (!item) return false;
        delete menus.redirectMenu;
        item.click({}, BrowserWindow.getAllWindows()[0], {});
        return true;
      });
      expect(opened).toBe(true);
      await expect(dialog).toBeVisible();
    };
    const openRowRedirect = async (row: Locator) => {
      await row.click({ button: 'right' });
      await expect
        .poll(() =>
          app.evaluate(() => {
            const { redirectMenu } = globalThis as typeof globalThis & { redirectMenu?: Menu };
            return redirectMenu?.items.map((item) => item.label);
          })
        )
        .toContain('Redirect');
      await selectRedirect();
      await expect(dialog.getByText(subject, { exact: true })).toBeVisible();
    };

    const controls = mainWindow.locator('.message-actions-wrap');
    const dropdown = controls.getByRole('button', { name: 'More options' });
    for (const theme of ['ui-dark', 'ui-light']) {
      await mainWindow.evaluate(
        (name) => (window as ReaderWindow).AppEnv.config.set('core.theme', name),
        theme
      );
      await expect(mainWindow.locator('#message-list iframe').first()).toHaveCSS(
        'color-scheme',
        theme === 'ui-dark' ? 'dark' : 'light'
      );
      const arrowRight = await dropdown.evaluate((el) => el.getBoundingClientRect().right);
      const dotsLeft = await more.evaluate((el) => el.getBoundingClientRect().left);
      expect.soft(dotsLeft).toBeGreaterThan(arrowRight);
      const icon = await controls.screenshot({ path: testInfo.outputPath(`${theme}-actions.png`) });
      const blank = await controls.screenshot({
        style: '.message-actions-ellipsis { visibility: hidden }',
      });
      expect.soft(icon.equals(blank), `blank actions button in ${theme}`).toBe(false);
    }

    const to = dialog.getByRole('textbox', { name: 'Redirect to', exact: true });
    await more.press('Enter');
    const labels = await app.evaluate(() => {
      const { redirectMenu } = globalThis as typeof globalThis & { redirectMenu: Menu };
      return redirectMenu.items.map((item) => item.label);
    });
    expect.soft(labels).not.toContain('Redirect');
    expect(labels).toContain('Show Original');
    await dropdown.press('Enter');
    const menu = controls.getByRole('menu');
    const items = (await menu.locator('.item').allTextContents()).map((label) => label.trim());
    expect(items.slice(-3)).toEqual(['Forward', 'Redirect', 'Show Original']);
    await menu.screenshot({ path: testInfo.outputPath('redirect-dropdown.png') });
    await menu.getByText('Redirect', { exact: true }).click();
    const from = dialog.getByRole('combobox', { name: 'Send through', exact: true });
    const send = dialog.getByRole('button', { name: 'Send redirect' });
    await expect(from).toHaveValue('mail1');
    await expect(to).toHaveValue('');
    await expect(to).toBeFocused();
    await expect(dialog.getByText(subject, { exact: true })).toBeVisible();
    await expect(dialog.locator('[contenteditable], input')).toHaveCount(0);
    await expect(send).toBeDisabled();
    await to.fill('new@example.test, invalid');
    await send.click();
    await expect(dialog.getByRole('alert')).toContainText('Enter valid recipient email addresses.');
    expect(fs.existsSync(capturePath)).toBe(false);
    await to.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(dropdown).toBeFocused();

    await threads(mainWindow).filter({ hasNotText: subject }).last().click();
    await openRowRedirect(originalRow);
    await expect(to).toHaveValue('');
    await from.selectOption('mail2');
    await expect(from.locator('option:checked')).toContainText('account2@example.test');
    await expect(from).toHaveAccessibleDescription('alias@example.test');
    await to.fill('new@example.test\nother@example.test');
    await dialog.screenshot({ path: testInfo.outputPath('redirect-confirmation.png') });

    const cdp = await mainWindow.context().newCDPSession(mainWindow);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 320,
      height: 640,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await expect(send).toBeInViewport({ ratio: 1 });
    await expect(from).toBeInViewport({ ratio: 1 });
    await expect(to).toBeInViewport({ ratio: 1 });
    await dialog.screenshot({ path: testInfo.outputPath('redirect-confirmation-320px.png') });
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await cdp.detach();

    await send.press('Enter');
    await expect(dialog).toHaveCount(0);
    const sends = fs.readFileSync(capturePath, 'utf8').trim().split('\n');
    expect(sends).toHaveLength(1);
    const task = JSON.parse(sends[0]);
    expect(task).toMatchObject({
      __cls: 'RedirectMessageTask',
      aid: 'mail2',
      sender: 'alias@example.test',
      recipients: ['new@example.test', 'other@example.test'],
    });
    expect(task.draft).toBeUndefined();
    expect(fs.readFileSync(task.filepath, 'utf8')).toBe(raw);
    await mainWindow.evaluate(
      (filepath) => require('mailspring-exports').EmlUtils.discardStagedEml(filepath),
      task.filepath
    );
    files.forEach((file, index) => expect(fs.readFileSync(filePath(file))).toEqual(bytes[index]));
    expect(source.get(id)).toBe(original);
    expect(sourceBody.get(id)).toBe(body);
    expect(app.windows().some((page) => /windowType%22%3A%22composer/.test(page.url()))).toBe(
      false
    );

    await mainWindow.evaluate(() => {
      (window as ReaderWindow).AppEnv.config.set('core.reading.groupByConversation', true);
    });
    await expect(originalRow).toHaveCount(0);
    await openRowRedirect(mainWindow.locator('#list-item-thread-000001'));
    await expect(to).toHaveValue('');
    await to.press('Escape');
    await expect(dialog).toHaveCount(0);
  } finally {
    db.close();
    if (electronApp) await closeApp(electronApp, configDir);
    else fs.rmSync(configDir, { recursive: true, force: true });
  }
});
