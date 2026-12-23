import { ElectronApplication, Locator, Page } from '@playwright/test';
import { _electron as electron } from 'playwright';
import path from 'path';
import fs from 'fs';
import os from 'os';
import Database from 'better-sqlite3';
import { seedSyntheticMailbox, syntheticAccounts } from './fixtures/synthetic-mailbox';

export const REPO_ROOT = path.resolve(__dirname, '..');
export const APP_ROOT = path.join(REPO_ROOT, 'app');

/**
 * Tutorial tip keys (the wrapped components' displayNames) marked as seen, so no
 * tip's popover backdrop sits over the window and intercepts clicks.
 */
const SEEN_TUTORIAL_TIPS = [
  'ActivityListButton',
  'CalendarNavRailItem',
  'GrammarCheckToggle',
  'LinkTrackingButton',
  'ModeToggle',
  'OpenTrackingButton',
  'SendLaterButton',
  'SendRemindersComposerButton',
  'SendRemindersPopoverButton',
  'ThreadSearchBar',
  'ToolbarSnooze',
  'ViewsHomeNavRailItem',
];

// ─── Config & Launch ───────────────────────────────────────────────────────

/** Create an isolated profile with offline accounts and seeded conversations. */
export function prepareTestConfigDir({
  accountCount = 1,
  threadCount = 36,
  groupByConversation,
}: { accountCount?: number; threadCount?: number; groupByConversation?: boolean } = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-e2e-'));
  const accounts = syntheticAccounts(accountCount);
  const config = {
    '*': {
      env: 'production',
      askedAboutAppMove: true,
      core: {
        themes: ['ui-light'],
        updates: { checkAutomatically: false },
        disabledPackages: [
          'message-view-on-github',
          'personal-level-indicators',
          'phishing-detection',
          'nylas-private-salesforce',
          'github-contact-card',
          'keybase',
          'composer-markdown',
          'composer-scheduler',
          'composer-mail-merge',
        ],
        // Specs that need Markdown turn it on; the rest drive the rich editor.
        composing: { markdown: false },
        reading: { groupByConversation },
        workspace: { mode: 'split' },
        keymapTemplate: 'Gmail',
        whatsNew: { seen: '2.0' },
        tutorial: { seen: SEEN_TUTORIAL_TIPS },
      },
      accounts,
      accountsVersion: 2,
      containerFolderDefault: '',
    },
  };

  try {
    seedSyntheticMailbox(APP_ROOT, dir, accounts, threadCount);
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config, null, 2));
    return dir;
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function isMainWindow(page: Page): boolean {
  try {
    const url = new URL(page.url());
    const loadSettings = url.searchParams.get('loadSettings');
    if (!loadSettings) return false;
    const settings = JSON.parse(decodeURIComponent(loadSettings));
    return settings.windowType === 'default';
  } catch {
    return false;
  }
}

export async function waitForMainWindow(
  electronApp: ElectronApplication,
  timeoutMs = 30_000
): Promise<Page> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    for (const page of electronApp.windows()) {
      if (isMainWindow(page)) {
        try {
          await page.locator('.item-compose').waitFor({ timeout: 2_000 });
          return page;
        } catch {
          // Still loading
        }
      }
    }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for main window. ` +
      `Found ${electronApp.windows().length} window(s).`
  );
}

export async function launchApp(configDir = prepareTestConfigDir()): Promise<{
  electronApp: ElectronApplication;
  mainWindow: Page;
  configDir: string;
}> {
  const executablePath = process.env.MAILSPRING_E2E_EXECUTABLE;
  // MAILSPRING_E2E_BACKGROUND=1 keeps the app's windows hidden so a run does not take focus.
  const backgroundArgs = process.env.MAILSPRING_E2E_BACKGROUND
    ? ['-r', path.join(__dirname, 'background-windows.js')]
    : [];
  const electronApp = await electron.launch({
    executablePath,
    args: [
      ...(executablePath ? [] : [...backgroundArgs, APP_ROOT, '--dev']),
      '--enable-logging',
      '--config-dir-path',
      configDir,
    ],
    env: { ...process.env, PLAYWRIGHT: '1' },
    timeout: 30_000,
  });

  const mainWindow = await waitForMainWindow(electronApp);

  // With no saved window state the app sizes itself to the display's work area, capped at
  // 1440x900, so smaller screens would get a smaller window and different visual snapshots.
  // Column widths need no pinning: they live in the profile's localStorage, which every run
  // starts without.
  await mainWindow.evaluate(() => {
    require('@electron/remote').getCurrentWindow().setContentSize(1440, 900);
  });

  // Auto-dismiss native Electron dialogs (sync error, credential issues, etc.)
  // so they don't block the renderer during tests. Must run after the main
  // window is ready to avoid "context destroyed" errors during init.
  try {
    await electronApp.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 0;
      dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false });
      dialog.showErrorBox = () => {};
    });
  } catch {
    // If main process context isn't available, fall back to no-op
  }

  // Auto-dismiss JavaScript dialogs (alert, confirm, beforeunload) in every window, including
  // the pre-warmed composer, preventing "No dialog is showing" protocol errors.
  const dismissDialogs = (page: Page) => page.on('dialog', dialog => dialog.dismiss().catch(() => {}));
  electronApp.windows().forEach(dismissDialogs);
  electronApp.on('window', dismissDialogs);

  return { electronApp, mainWindow, configDir };
}

export async function closeApp(electronApp: ElectronApplication | undefined, configDir: string) {
  if (electronApp) {
    await electronApp.close();
    // Wait for OS to fully release the process and singleInstanceLock
    await new Promise(r => setTimeout(r, 3_000));
  }
  if (configDir && fs.existsSync(configDir)) {
    fs.rmSync(configDir, { recursive: true, force: true });
  }
}

// ─── Thread List Helpers ───────────────────────────────────────────────────

/** Get all thread list items */
export function threads(page: Page): Locator {
  return page.locator('.thread-list .list-item');
}

/** Click a thread to focus it */
export async function focusThread(page: Page, index = 0) {
  const thread = threads(page).nth(index);
  await thread.click();
  return thread;
}

/** Open a thread in the message list (click + wait for messages) */
export async function openThread(page: Page, index = 0) {
  await focusThread(page, index);
  await page.locator('#message-list').waitFor({ timeout: 5_000 });
}

/** Get the subject text of a thread */
export async function threadSubject(page: Page, index = 0): Promise<string> {
  return (await threads(page).nth(index).locator('.subject').textContent()) || '';
}

/** Check if a thread's star icon shows starred state */
export async function isThreadStarred(page: Page, index = 0): Promise<boolean> {
  const icon = threads(page).nth(index).locator('.thread-icon');
  return (await icon.getAttribute('aria-pressed')) === 'true';
}

// ─── Sidebar Helpers ───────────────────────────────────────────────────────

/** Click a sidebar folder by name */
export async function clickSidebarFolder(page: Page, name: string) {
  await page.locator(`.account-sidebar .item .name:has-text("${name}")`).first().click();
}

// ─── Task Capture Helpers ─────────────────────────────────────────────
// Because the mailsync C++ process may not be running in the test env,
// tasks sent via Actions.queueTask may not reach the database. Instead,
// we intercept them at the Flux action layer in the renderer process.

/**
 * Run a JS string in the main window via the main process's
 * webContents.executeJavaScript(). `page.evaluate` is the normal tool (eval is
 * enabled under PLAYWRIGHT); this is for code that must run from the main
 * process side, e.g. before a Page handle is available.
 */
export async function executeInRenderer(electronApp: ElectronApplication, code: string): Promise<any> {
  return electronApp.evaluate(async ({ BrowserWindow }, js) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.webContents.getURL().includes('windowType%22%3A%22default')) {
        return await win.webContents.executeJavaScript(js);
      }
    }
    throw new Error('Main window not found');
  }, code);
}

/** The main window, or throw. Prefer `page.evaluate` on it over `executeInRenderer`. */
function mainWindowOf(electronApp: ElectronApplication): Page {
  const page = electronApp.windows().find(isMainWindow);
  if (!page) throw new Error('Main window not found');
  return page;
}

// Only the fields specs assert on; Task instances hold Models that don't serialize.
type CapturedTask = {
  __cls: string;
  id: string;
  accountId: string;
  starred?: boolean;
  unread?: boolean;
  threadIds?: string[];
  messageIds?: string[];
  path?: string;
  existingPath?: string;
  folder?: { displayName: string; role: string };
  labelsToAdd?: { displayName: string; role: string }[];
  labelsToRemove?: { displayName: string; role: string }[];
};

/**
 * Listen to Actions.queueTask / queueTasks in the main window and record each
 * task on `window.__capturedTasks`, so specs can assert on what the UI asked
 * the sync engine to do without mailsync running.
 */
export async function installTaskCapture(electronApp: ElectronApplication) {
  await mainWindowOf(electronApp).evaluate(() => {
    const w = window as any;
    w.__capturedTasks = [];
    const capture = (task: any) => {
      const summarize = (c: any) => ({ displayName: c.displayName, role: c.role });
      w.__capturedTasks.push({
        __cls: task.constructor.name,
        id: task.id,
        accountId: task.accountId,
        starred: task.starred,
        unread: task.unread,
        threadIds: task.threadIds,
        messageIds: task.messageIds,
        path: task.path,
        existingPath: task.existingPath,
        folder: task.folder ? summarize(task.folder) : undefined,
        labelsToAdd: task.labelsToAdd?.map(summarize),
        labelsToRemove: task.labelsToRemove?.map(summarize),
      });
    };
    w.$m.Actions.queueTask.listen(capture);
    w.$m.Actions.queueTasks.listen((tasks: any[]) => tasks?.forEach(capture));
  });
}

export async function getCapturedTasks(page: Page): Promise<CapturedTask[]> {
  return page.evaluate(() => (window as any).__capturedTasks ?? []);
}

export async function clearCapturedTasks(electronApp: ElectronApplication) {
  await mainWindowOf(electronApp).evaluate(() => {
    (window as any).__capturedTasks = [];
  });
}

/** Wait for a captured task matching a predicate; resolves null on timeout. */
export async function waitForCapturedTask(
  page: Page,
  matcher: (task: CapturedTask) => boolean,
  timeoutMs = 10_000
): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const match = (await getCapturedTasks(page)).find(matcher);
    if (match) return match;
    await new Promise(r => setTimeout(r, 300));
  }
  return null;
}

// ─── Native Menu Intercept ────────────────────────────────────────────
// Electron context menus (via @electron/remote Menu) are native OS menus
// that Playwright cannot interact with. @electron/remote uses non-configurable
// getters and per-instance proxy methods, so neither the Menu constructor
// nor Menu.prototype.popup can be patched.
//
// Instead, we intercept the `contextmenu` DOM event in the capturing phase
// and walk the React fiber tree to find the OutlineViewItem component
// instance, then call its callback methods directly.

/**
 * Install the context menu interceptor. Call once per app launch.
 * After this, use triggerMenuAction() before a right-click to auto-trigger
 * a specific menu action (Rename, Delete, New Subfolder, etc.).
 */
export async function installMenuIntercept(electronApp: ElectronApplication) {
  await mainWindowOf(electronApp).evaluate(() => {
    const w = window as any;
    w.__menuAutoClick = null;

    document.addEventListener(
      'contextmenu',
      event => {
        const label: string | null = w.__menuAutoClick;
        if (!label) return;

        w.__menuAutoClick = null;
        event.stopImmediatePropagation();
        event.preventDefault();

        const treeitem = (event.target as Element).closest('[role="treeitem"]') as any;
        if (!treeitem) return;

        const fiberKey = Object.keys(treeitem).find(
          k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
        );
        if (!fiberKey) return;

        // Walk up to the OutlineViewItem instance and call its handler directly.
        for (let fiber = treeitem[fiberKey]; fiber; fiber = fiber.return) {
          const instance = fiber.stateNode;
          if (!instance || typeof instance._onEdit !== 'function') continue;
          if (/rename/i.test(label)) instance._onEdit();
          else if (/delete/i.test(label)) instance._onDelete();
          else if (/sub(folder|label)/i.test(label)) instance._onCreateChildTriggered();
          break;
        }
      },
      true
    );
  });
}

/**
 * Set the menu intercept to auto-trigger a specific action on the next
 * right-click. Must be called BEFORE the right-click.
 *
 * Supported labels: "Rename", "Delete", "Subfolder", "Sublabel"
 */
export async function triggerMenuAction(electronApp: ElectronApplication, labelSubstring: string) {
  await mainWindowOf(electronApp).evaluate(label => {
    (window as any).__menuAutoClick = label;
  }, labelSubstring);
}

// ─── Search Helpers ───────────────────────────────────────────────────

/** Clear the search bar by clicking the X button, then wait for inbox to reload */
export async function clearSearch(page: Page) {
  const clearBtn = page.locator('.thread-search-bar .search-accessory.clear');
  if ((await clearBtn.count()) > 0) {
    await clearBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await page.waitForTimeout(1_000);
}

// ─── Composer Helpers ──────────────────────────────────────────────────────

/** Find a composer across all windows, returns the Page that contains it */
export async function findComposer(
  electronApp: ElectronApplication,
  timeoutMs = 15_000
): Promise<Page | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    for (const page of electronApp.windows()) {
      try {
        const count = await page.locator('.composer-inner-wrap').count();
        if (count > 0) return page;
      } catch {
        // page may be closing
      }
    }
    await new Promise(r => setTimeout(r, 500));
  }
  return null;
}

/** Close any open composer popout windows */
export async function closeComposerWindows(electronApp: ElectronApplication) {
  for (const page of electronApp.windows()) {
    try {
      const url = new URL(page.url());
      const loadSettings = url.searchParams.get('loadSettings');
      if (loadSettings) {
        const settings = JSON.parse(decodeURIComponent(loadSettings));
        if (settings.windowType === 'composer') {
          await page.close();
        }
      }
    } catch {
      // ignore
    }
  }
}

// ─��─ SQLite Database Helpers ───────────────────────────────────────────────

/** Open the test database (read-only) */
export function openTestDB(configDir: string): Database.Database {
  const dbPath = path.join(configDir, 'edgehill.db');
  return new Database(dbPath, { readonly: true });
}

/** Query Task objects from the database */
export function queryTasks(configDir: string): any[] {
  const db = openTestDB(configDir);
  try {
    const rows = db.prepare('SELECT data FROM Task ORDER BY rowid DESC').all() as any[];
    return rows.map(r => JSON.parse(r.data));
  } finally {
    db.close();
  }
}

/**
 * Wait for a task matching a predicate to appear in the database.
 * Useful for verifying that UI actions create the expected tasks.
 */
export async function waitForTask(
  configDir: string,
  matcher: (task: any) => boolean,
  timeoutMs = 10_000
): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const tasks = queryTasks(configDir);
    const match = tasks.find(matcher);
    if (match) return match;
    await new Promise(r => setTimeout(r, 500));
  }
  return null;
}

/** Count threads in the database */
export function countThreadsInDB(configDir: string): number {
  const db = openTestDB(configDir);
  try {
    const row = db.prepare('SELECT COUNT(*) as count FROM Thread').get() as any;
    return row.count;
  } finally {
    db.close();
  }
}
