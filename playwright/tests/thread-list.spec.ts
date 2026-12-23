import { test, expect, ElectronApplication, Page } from '@playwright/test';
import path from 'path';
import fs from 'fs';
import Database from 'better-sqlite3';
import {
  launchApp,
  closeApp,
  openTestDB,
  prepareTestConfigDir,
  threads,
  focusThread,
  openThread,
  threadSubject,
  clickSidebarFolder,
  findComposer,
  closeComposerWindows,
  installTaskCapture,
  clearCapturedTasks,
  waitForCapturedTask,
} from '../helpers';

declare const AppEnv: {
  getLoadSettings(): { resourcePath: string };
  config: { set(key: string, value: boolean): void };
  mailsyncBridge: { _onIncomingMessages(lines: string[]): void };
};

interface ThreadQuery {
  objectClass(): string;
  range(): { offset: number };
}

interface ThreadListPage {
  range(): { start: number };
  modelWithId(id: string): { __messages?: { snippet: string }[] } | undefined;
}

let electronApp: ElectronApplication;
let mainWindow: Page;
let configDir: string;

test.beforeAll(async () => {
  const dir = prepareTestConfigDir({ threadCount: 420, groupByConversation: true });
  ({ electronApp, mainWindow, configDir } = await launchApp(dir));
  await installTaskCapture(electronApp);
});

test.afterAll(async () => {
  await closeApp(electronApp, configDir);
});

// --- Thread list navigation ---

test('thread list shows multiple threads', async () => {
  await expect.poll(() => threads(mainWindow).count()).toBeGreaterThan(5);
});

test('clicking a thread focuses it', async () => {
  const thread = await focusThread(mainWindow);
  await expect(thread).toHaveClass(/focused/, { timeout: 3_000 });
});

test('j/k navigate between threads (Gmail shortcuts)', async () => {
  const items = threads(mainWindow);
  await focusThread(mainWindow, 0);
  await expect(items.first()).toHaveClass(/focused/);

  await mainWindow.keyboard.press('j');
  await expect(items.nth(1)).toHaveClass(/focused/, { timeout: 2_000 });

  await mainWindow.keyboard.press('k');
  await expect(items.first()).toHaveClass(/focused/, { timeout: 2_000 });
});

test('arrow keys navigate between threads', async () => {
  const items = threads(mainWindow);
  await focusThread(mainWindow, 0);

  await mainWindow.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toHaveClass(/focused/, { timeout: 2_000 });

  await mainWindow.keyboard.press('ArrowUp');
  await expect(items.first()).toHaveClass(/focused/, { timeout: 2_000 });
});

// Note: 's toggles star' is tested in thread-actions.spec.ts

// --- Open thread (split view) ---

test('o / Enter opens thread in message list (split view)', async () => {
  await focusThread(mainWindow, 0);
  await mainWindow.keyboard.press('o');
  await expect(mainWindow.locator('#message-list')).toBeVisible({ timeout: 5_000 });
  await expect(mainWindow.locator('.message-item-wrap')).toBeVisible({ timeout: 5_000 });
});

test('message list shows reply area at bottom', async () => {
  await expect(mainWindow.locator('.footer-reply-area-wrap')).toBeVisible({ timeout: 5_000 });
});

// --- Go back to thread list ---

test('u returns to thread list from message view', async () => {
  await focusThread(mainWindow, 0);
  await mainWindow.keyboard.press('u');
  await expect(mainWindow.locator('.thread-list')).toBeVisible();
});

// --- Archive ---

test('e archives focused thread and creates a task', async () => {
  await clickSidebarFolder(mainWindow, 'Inbox');
  await mainWindow.waitForTimeout(1_000);
  await focusThread(mainWindow, 0);
  await clearCapturedTasks(electronApp);

  await mainWindow.keyboard.press('e');

  const task = await waitForCapturedTask(
    mainWindow,
    t => t.__cls === 'ChangeFolderTask' || t.__cls === 'ChangeLabelsTask'
  );
  expect(task).not.toBeNull();
});

// --- Reply / Forward ---

test('r opens reply composer', async () => {
  await openThread(mainWindow, 0);
  await mainWindow.keyboard.press('r');
  const composerPage = await findComposer(electronApp);
  expect(composerPage).not.toBeNull();

  const composer = composerPage!.locator('.composer-inner-wrap').last();
  await expect(composer).toBeVisible({ timeout: 5_000 });
  await expect(composer.locator('.composer-participant-field').first()).toBeVisible();

  await composerPage!.keyboard.press('Meta+Escape');
  await closeComposerWindows(electronApp);
});

test('a opens reply-all composer', async () => {
  await openThread(mainWindow, 0);
  await mainWindow.keyboard.press('a');

  const composerPage = await findComposer(electronApp);
  expect(composerPage).not.toBeNull();
  await expect(composerPage!.locator('.composer-inner-wrap').last()).toBeVisible({ timeout: 5_000 });

  await composerPage!.keyboard.press('Meta+Escape');
  await closeComposerWindows(electronApp);
});

test('f opens forward composer', async () => {
  await openThread(mainWindow, 0);
  await mainWindow.keyboard.press('f');

  const composerPage = await findComposer(electronApp);
  expect(composerPage).not.toBeNull();
  await expect(composerPage!.locator('.composer-inner-wrap').last()).toBeVisible({ timeout: 5_000 });

  await composerPage!.keyboard.press('Meta+Escape');
  await closeComposerWindows(electronApp);
});

// --- Sidebar folder navigation ---

test('clicking sidebar folders switches thread list', async () => {
  await clickSidebarFolder(mainWindow, 'Sent');
  await mainWindow.waitForTimeout(1_000);

  await clickSidebarFolder(mainWindow, 'Inbox');
  await mainWindow.waitForTimeout(1_000);
  await expect(threads(mainWindow).first()).toBeVisible();
});

// --- Screenshots ---

test('capture thread list screenshot', async () => {
  const dir = path.join(__dirname, '..', 'test-results');
  fs.mkdirSync(dir, { recursive: true });
  try {
    await mainWindow.screenshot({
      path: path.join(dir, 'thread-list.png'),
    });
  } catch (e) {
    // Ignore transient Playwright protocol errors from dialog mocking
    if (!`${e}`.includes('handleJavaScriptDialog')) throw e;
  }
});

test('changing starred-first order keeps the open conversation and selected rows', async () => {
  const firstId = () =>
    mainWindow.evaluate(
      () =>
        (window as any).$m.QuerySubscriptionPool._subscriptions['thread-list']._lastResult.ids()[0]
    );
  const selectedIds = () =>
    mainWindow.evaluate(() => {
      const root = AppEnv.getLoadSettings().resourcePath;
      const store = require(`${root}/internal_packages/thread-list/lib/thread-list-store`).default;
      return store.dataSource().selection.ids().sort();
    });
  await expect(threads(mainWindow).first()).toBeVisible();
  const ordinaryFirst = await firstId();
  await focusThread(mainWindow, 1);
  const opened = await mainWindow.locator('.thread-list .focused').getAttribute('id');
  await expect(mainWindow.locator('.message-item-wrap')).toBeVisible();

  const toggle = async (enabled: boolean) => {
    await mainWindow.keyboard.press('Meta+,');
    await mainWindow
      .locator('.preferences-sidebar .item')
      .getByText('Mail', { exact: true })
      .click();
    const setting = mainWindow.getByRole('switch', { name: 'Show starred conversations first' });
    await expect(setting).toHaveAttribute('aria-checked', String(!enabled));
    await setting.press('Space');
    await expect(setting).toHaveAttribute('aria-checked', String(enabled));
    await mainWindow
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Mail' })
      .click();
    await expect(mainWindow.locator('.preferences-wrap')).not.toBeVisible();
  };

  await toggle(true);
  await expect.poll(firstId).toBe('thread-000401');
  await expect(mainWindow.locator('.thread-list .focused')).toHaveAttribute('id', opened!);
  await expect(mainWindow.locator('.message-item-wrap')).toBeVisible();

  await mainWindow
    .locator('.thread-list .list-item:not(.focused)')
    .first()
    .click({ modifiers: ['Meta'] });
  await expect.poll(selectedIds).toHaveLength(2);
  const before = await selectedIds();
  const cursorBefore = await mainWindow
    .getByRole('listbox', { name: 'Inbox' })
    .getAttribute('aria-activedescendant');

  await toggle(false);
  await expect.poll(firstId).toBe(ordinaryFirst);
  await expect.poll(selectedIds).toEqual(before);
  await expect(mainWindow.getByRole('listbox', { name: 'Inbox' })).toHaveAttribute(
    'aria-activedescendant',
    cursorBefore!
  );
});

test('star changes keep the open conversation reachable after it moves beyond the current window', async () => {
  await mainWindow.evaluate(() =>
    AppEnv.config.set('core.reading.showStarredConversationsFirst', true)
  );
  await expect(threads(mainWindow).first()).toHaveAttribute('id', 'list-item-thread-000401');
  const targetId = 'thread-000116';
  const target = mainWindow.locator(`#list-item-${targetId}`);
  const viewport = mainWindow.locator('.thread-list .scroll-region-content').first();
  await viewport.evaluate((el) => {
    const row = el.querySelector<HTMLElement>('[role="option"]');
    if (!row) throw new Error('The thread list has no rows');
    el.scrollTop = row.offsetHeight * 8;
  });
  await target.click();
  await expect(target).toHaveClass(/focused/);

  const focusedId = () =>
    mainWindow.evaluate(() => (window as any).$m.FocusedContentStore.focusedId('thread'));
  const loadedWindowStart = () =>
    mainWindow.evaluate(
      () =>
        (window as any).$m.QuerySubscriptionPool._subscriptions['thread-list']._lastResult.range()
          .start
    );
  const expectedOrder = () => {
    const db = openTestDB(configDir);
    try {
      return db
        .prepare(
          `
        SELECT t.id, t.starred FROM Thread t INNER JOIN ThreadCategory c ON c.id = t.id
        WHERE c.value = 'mail1-inbox' AND c.inAllMail != 0
        ORDER BY t.starred > 0 DESC, t.lastMessageReceivedTimestamp DESC, t.id ASC
      `
        )
        .all() as { id: string; starred: number }[];
    } finally {
      db.close();
    }
  };

  const toggleWithOfflineDelta = async (starred: boolean) => {
    await clearCapturedTasks(electronApp);
    await mainWindow.keyboard.press('s');
    expect(
      await waitForCapturedTask(
        mainWindow,
        (task) => task.__cls === 'ChangeStarredTask' && task.threadIds?.includes(targetId) === true
      )
    ).toMatchObject({ starred });

    // The offline fixture has no IMAP server. Feed the renderer the same local
    // thread delta it receives after Mailsync commits a star change.
    const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
    let model: { data: string };
    try {
      db.prepare(
        "UPDATE Thread SET starred = ?, data = json_set(data, '$.starred', ?) WHERE id = ?"
      ).run(Number(starred), Number(starred), targetId);
      model = db.prepare('SELECT data FROM Thread WHERE id = ?').get(targetId) as { data: string };
    } finally {
      db.close();
    }
    await mainWindow.evaluate((data) => {
      AppEnv.mailsyncBridge._onIncomingMessages([
        JSON.stringify({ type: 'persist', modelClass: 'Thread', modelJSONs: [JSON.parse(data)] }),
      ]);
    }, model.data);
  };

  const otherThreadId = 'thread-000401';
  const messageUpdate = 'Message changed while the new window was loading';
  await mainWindow.evaluate(
    ({ otherThreadId, messageUpdate }) => {
      const { DatabaseStore } = (window as any).$m;
      const root = AppEnv.getLoadSettings().resourcePath;
      const source = require(
        `${root}/internal_packages/thread-list/lib/thread-list-store`
      ).default.dataSource();
      const probe = { held: false, updated: false, release: () => {} };
      const held = new Promise<void>((resolve) => {
        probe.release = resolve;
      });
      const run = DatabaseStore.run;
      DatabaseStore.run = function (query: ThreadQuery, options?: { format: boolean }) {
        if (!probe.held && query.objectClass() === 'Thread' && query.range().offset > 0) {
          probe.held = true;
          return held.then(() => run.call(this, query, options));
        }
        return run.call(this, query, options);
      };
      const unlisten = source.listen(({ next }: { next?: ThreadListPage } = {}) => {
        const messages = next?.modelWithId(otherThreadId)?.__messages;
        if (
          next?.range().start === 0 &&
          messages?.some((message) => message.snippet === messageUpdate)
        ) {
          probe.updated = true;
        }
      }, source);
      (window as any).pageProbe = {
        probe,
        release: () => {
          DatabaseStore.run = run;
          unlisten();
          probe.release();
        },
      };
    },
    { otherThreadId, messageUpdate }
  );

  try {
    await toggleWithOfflineDelta(false);
    await expect
      .poll(() => mainWindow.evaluate(() => (window as any).pageProbe.probe.held))
      .toBe(true);
    const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
    let data: string;
    try {
      db.prepare("UPDATE Message SET data = json_set(data, '$.snippet', ?) WHERE threadId = ?").run(
        messageUpdate,
        otherThreadId
      );
      ({ data } = db.prepare('SELECT data FROM Message WHERE threadId = ?').get(otherThreadId) as {
        data: string;
      });
    } finally {
      db.close();
    }
    await mainWindow.evaluate((data) => {
      AppEnv.mailsyncBridge._onIncomingMessages([
        JSON.stringify({ type: 'persist', modelClass: 'Message', modelJSONs: [JSON.parse(data)] }),
      ]);
    }, data);
    await expect
      .poll(() => mainWindow.evaluate(() => (window as any).pageProbe.probe.updated))
      .toBe(true);
  } finally {
    await mainWindow.evaluate(() => (window as any).pageProbe.release());
  }
  expect(expectedOrder().findIndex((row) => row.id === targetId)).toBeGreaterThan(200);
  await expect.poll(focusedId).toBe(targetId);
  await expect.poll(loadedWindowStart).toBeGreaterThan(0);
  await expect(target).toBeInViewport();

  const ids = expectedOrder().map((row) => row.id);
  await mainWindow.keyboard.press('j');
  await expect.poll(focusedId).toBe(ids[ids.indexOf(targetId) + 1]);

  await target.click();
  await toggleWithOfflineDelta(true);
  await expect.poll(focusedId).toBe(targetId);
  await expect.poll(loadedWindowStart).toBe(0);
  await expect(target).toBeInViewport();

  await clickSidebarFolder(mainWindow, 'Sent');
  await expect(threads(mainWindow).first().getByRole('button', { name: 'Unstar' })).toBeVisible();
  await electronApp.close();
  ({ electronApp, mainWindow } = await launchApp(configDir));
  await clickSidebarFolder(mainWindow, 'Inbox');
  await expect(threads(mainWindow).first()).toHaveAttribute('id', 'list-item-thread-000401');
});
