import { test, expect, Page } from '@playwright/test';
import path from 'path';
import Database from 'better-sqlite3';
import {
  prepareTestConfigDir,
  launchApp,
  closeApp,
  installTaskCapture,
  waitForCapturedTask,
  threads,
  clickSidebarFolder,
} from '../helpers';

declare const AppEnv: {
  config: { set(key: string, value: boolean): void };
  mailsyncBridge: { _onIncomingMessages(messages: string[]): void };
};

// Five Inbox messages. The fifth is also in Sent, and the sixth is only in Sent.
function seedConversation(configDir: string) {
  const db = new Database(path.join(configDir, 'edgehill.db'));
  try {
    const threadId = 'thread-000005';
    const update = db.prepare(`UPDATE Message SET threadId = ?, date = ?, data = ?
      WHERE id = ?`);
    const body = db.prepare('UPDATE MessageBody SET value = ? WHERE id = ?');
    for (let index = 1; index <= 6; index++) {
      const id = 'message-00000' + index;
      const row = db.prepare('SELECT data FROM Message WHERE id = ?').get(id) as { data: string };
      const message = JSON.parse(row.data);
      message.date = 1700000000 + index * 60;
      message.threadId = threadId;
      message.from = [
        {
          name: ['', 'Ada', 'Bea', 'Chris', 'Dan', 'Elena', 'Fran'][index],
          email: 'sender' + index + '@example.test',
        },
      ];
      message.snippet = 'Preview ' + index;
      message.subject = 'Weekend plans';
      if (index === 6) delete message.folders['mail1-inbox'];
      update.run(threadId, message.date, JSON.stringify(message), id);
      body.run(('<p>Reply number ' + index + '</p>').repeat(20), id);
    }
    db.exec(`
      DELETE FROM MessageFolder WHERE messageId = 'message-000006' AND folderId = 'mail1-inbox';
      DELETE FROM ThreadCategory WHERE id != 'thread-000005';
      DELETE FROM Thread WHERE id != 'thread-000005';
    `);
  } finally {
    db.close();
  }
}

test('folder rows open the corresponding reply and keep the whole conversation available', async () => {
  const dir = prepareTestConfigDir({ threadCount: 7 });
  seedConversation(dir);
  const { electronApp, mainWindow: page } = await launchApp(dir);
  try {
    await installTaskCapture(electronApp);
    const rows = threads(page);
    await expect(rows).toHaveCount(5);
    await expect(rows.locator('.snippet')).toHaveText([5, 4, 3, 2, 1].map((i) => 'Preview ' + i));
    await expect(rows.nth(2)).toContainText('Chris');
    await expect(rows.nth(2)).not.toContainText('Dan');
    await rows.nth(2).click();
    const selected = page.locator('#message-list [role="listitem"][aria-current="true"]');
    await expect(selected.frameLocator('iframe').locator('body')).toContainText('Reply number 3');
    await expect(selected.locator('.message-header').first()).toBeInViewport();
    await expect(
      page.locator('#message-list').frameLocator('iframe').last().locator('body')
    ).toContainText('Reply number 6');
    await expect
      .poll(() =>
        selected.evaluate((el) => {
          const pane = el.closest('.scroll-region-content');
          if (!pane) throw new Error('The message has no scroll pane');
          return el.getBoundingClientRect().top - pane.getBoundingClientRect().top;
        })
      )
      .toBeLessThan(10);
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(3)).toHaveClass(/focused/);
    await expect(selected.frameLocator('iframe').locator('body')).toContainText('Reply number 2');
    await expect(selected.locator('.message-header').first()).toBeInViewport();
    await page.keyboard.press('s');
    expect(
      await waitForCapturedTask(page, (task) => task.__cls === 'ChangeStarredTask')
    ).toMatchObject({
      threadIds: [],
      messageIds: ['message-000002'],
    });
    await clickSidebarFolder(page, 'Sent');
    await expect(rows.locator('.snippet')).toHaveText(['Preview 6', 'Preview 5']);
    await page.keyboard.press('Meta+,');
    await page.locator('.preferences-sidebar .item').getByText('Mail', { exact: true }).click();
    const grouping = page.getByRole('switch', {
      name: 'Group messages by conversation in folders',
    });
    await expect(grouping).toHaveAttribute('aria-checked', 'false');
    await grouping.press('Space');
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Mail' })
      .click();
    await clickSidebarFolder(page, 'Inbox');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('(6)');
  } finally {
    await closeApp(electronApp, dir);
  }
});

test('Enter opens the conversation with the keyboard-selected reply in view', async () => {
  const dir = prepareTestConfigDir({ threadCount: 7 });
  seedConversation(dir);
  const { electronApp, mainWindow: page } = await launchApp(dir);
  try {
    const rows = threads(page);
    await rows.filter({ hasText: 'Preview 4' }).click();
    await page.keyboard.press('ArrowDown');
    await expect(rows.filter({ hasText: 'Preview 3' })).toHaveClass(/focused/);

    await page.keyboard.press('Enter');
    let popout: Page | undefined;
    await expect
      .poll(() => {
        popout = electronApp.windows().find((window) => {
          const settings = new URL(window.url() || 'about:blank').searchParams.get('loadSettings');
          return settings && JSON.parse(settings).windowType === 'thread-popout';
        });
        return Boolean(popout);
      })
      .toBe(true);
    if (!popout) throw new Error('The conversation did not open in a pop-out');
    const selected = popout.locator('#message-list [role="listitem"][aria-current="true"]');
    await expect(selected.frameLocator('iframe').locator('body')).toContainText('Reply number 3');
    await expect(selected.locator('.message-header').first()).toBeInViewport({ ratio: 0.95 });
    await expect(
      selected.frameLocator('iframe').getByText('Reply number 3').first()
    ).toBeInViewport();
    await expect(selected.locator('.message-item-white-wrap')).toHaveCSS('outline-width', '2px');
    await expect(
      popout.locator('#message-list').frameLocator('iframe').last().locator('body')
    ).toContainText('Reply number 6');
  } finally {
    await closeApp(electronApp, dir);
  }
});

for (const starredFirst of [false, true]) {
  test(`All Inboxes updates ordered rows and focus after trash and undo (${starredFirst ? 'starred' : 'date'} first)`, async () => {
    const dir = prepareTestConfigDir({ accountCount: 2, threadCount: 12 });
    const { electronApp, mainWindow: page } = await launchApp(dir);
    const db = new Database(path.join(dir, 'edgehill.db'));
    try {
      await installTaskCapture(electronApp);
      await page.evaluate((enabled) => {
        AppEnv.config.set('core.reading.showStarredConversationsFirst', enabled);
        const { Actions, AccountStore, MailboxPerspective } = (window as any).$m;
        const accounts: { id: string }[] = AccountStore.accounts();
        Actions.focusMailboxPerspective(MailboxPerspective.forInbox(accounts.map(({ id }) => id)));
      }, starredFirst);
      const rows = threads(page);
      const id = starredFirst ? 'message-000002' : 'message-000004';
      const accountId = starredFirst ? 'mail1' : 'mail2';
      const trashId = `${accountId}-trash`;
      const target = page.locator(`#list-item-${id}`);
      await target.click();
      await expect(target).toHaveClass(/focused/);
      const rowIds = () => rows.evaluateAll((items) => items.map((item) => item.id));
      if (starredFirst) {
        await expect.poll(async () => (await rowIds())[0]).toEqual('list-item-message-000002');
      }
      const original = await rowIds();
      expect(original).toContain('list-item-message-000004');
      const index = original.indexOf(`list-item-${id}`);
      expect(index).toBeGreaterThanOrEqual(0);
      const nextFocus = page.locator(`#${original[index === 0 ? 1 : index - 1]}`);
      const previous = db.prepare('SELECT data FROM Message WHERE id = ?').get(id) as {
        data: string;
      };

      const publishMove = async (data: string, destination?: string) => {
        db.transaction(() => {
          db.prepare('UPDATE Message SET data = ? WHERE id = ?').run(data, id);
          db.prepare('UPDATE MessageFolder SET pendingFolderId = ? WHERE messageId = ?').run(
            destination ?? null,
            id
          );
        })();
        await page.evaluate((json) => {
          AppEnv.mailsyncBridge._onIncomingMessages([
            JSON.stringify({
              type: 'persist',
              modelClass: 'Message',
              modelJSONs: [JSON.parse(json)],
            }),
          ]);
        }, data);
      };

      await page.keyboard.type('#');
      const trash = await waitForCapturedTask(
        page,
        (task) => task.__cls === 'ChangeFolderTask' && task.messageIds?.includes(id) === true
      );
      expect(trash).toMatchObject({ accountId, folder: { role: 'trash' } });
      await publishMove(
        JSON.stringify({
          ...JSON.parse(previous.data),
          folders: { [trashId]: starredFirst ? 2 : 0 },
        }),
        trashId
      );
      await expect.poll(rowIds).toEqual(original.filter((rowId) => rowId !== `list-item-${id}`));
      await expect(nextFocus).toHaveClass(/focused/);

      await page.keyboard.press('Meta+z');
      const undo = await waitForCapturedTask(
        page,
        (task) =>
          task.__cls === 'ChangeFolderTask' &&
          task.id !== trash.id &&
          task.messageIds?.includes(id) === true
      );
      expect(undo).toMatchObject({ accountId, folder: { role: 'inbox' } });
      await publishMove(previous.data);
      await expect.poll(rowIds).toEqual(original);
      await expect(nextFocus).toHaveClass(/focused/);
    } finally {
      db.close();
      await closeApp(electronApp, dir);
    }
  });
}
