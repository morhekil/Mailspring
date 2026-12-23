import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { expect, Page, test } from '@playwright/test';
import type { BrowserWindow } from 'electron';
import {
  closeApp,
  closeComposerWindows,
  launchApp,
  openThread,
  prepareTestConfigDir,
  threadSubject,
} from '../helpers';

const inlineImage = 'http://127.0.0.1:1/startup-photo.png';
const receipt = 'https://getmailspring.com/open/MAIL1/startup-receipt';

function profileWithSignature() {
  const dir = prepareTestConfigDir();
  const file = path.join(dir, 'config.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config['*'].signatures = {
    startup: { id: 'startup', title: 'Startup', body: '<div>Startup signature</div>' },
  };
  config['*'].defaultSignatures = { 'account1@example.test': 'startup' };
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  const db = new Database(path.join(dir, 'edgehill.db'), { fileMustExist: true });
  try {
    db.prepare('UPDATE MessageBody SET value = value || ?').run(
      `<img src="${inlineImage}" width="120" height="80" alt="Startup photo"><img src="${receipt}">`
    );
  } finally {
    db.close();
  }
  return dir;
}

const openQuoteDraftBody = (page: Page, header: string): Promise<string | undefined> =>
  page.evaluate((quoteHeader) => {
    const app = window as any;
    const threadId = app.$m.MessageStore.threadId();
    return Object.values(app.$m.DraftStore._draftSessions)
      .map((session: any) => session.draft())
      .find((draft) => draft?.[quoteHeader] && draft.threadId === threadId)?.body;
  }, header);

async function quoteThread(page: Page, thread: number, key: 'r' | 'f') {
  await openThread(page, thread);
  await expect(page.locator('#message-list .message-subject')).toContainText(
    await threadSubject(page, thread)
  );
  await page.keyboard.press(key);
  const header = key === 'r' ? 'replyToHeaderMessageId' : 'forwardedHeaderMessageId';
  await expect.poll(() => openQuoteDraftBody(page, header)).toBeDefined();
  const body = await openQuoteDraftBody(page, header);
  expect(body).toContain('<signature id="startup">');
  expect(body).toContain(inlineImage);
  expect(body).not.toContain(receipt);
}

/**
 * PackageManager activates packages without `syncInit` 800 ms after the window starts. Holding
 * that timer keeps the window in its startup state for as long as the test needs.
 */
function holdDeferredPackages() {
  const app = window as any;
  const schedule = window.setTimeout.bind(window);
  const held: (() => void)[] = [];
  app.setTimeout = (callback: () => void, delay?: number, ...args: any[]) =>
    delay === 800 ? held.push(callback) : schedule(callback, delay, ...args);
  app.activateDeferredPackages = () => held.splice(0).forEach((callback) => callback());
}

const deferredPackagesActive = (page: Page) =>
  page.evaluate(() => (window as any).AppEnv.packages.isPackageActive('composer-templates'));

test('startup replies and forwards strip receipts and preserve signatures and inline images', async () => {
  const { electronApp, mainWindow: startup, configDir } = await launchApp(profileWithSignature());
  try {
    await electronApp.context().addInitScript(holdDeferredPackages);
    const browserWindow = await electronApp.browserWindow(startup);
    await Promise.all([
      startup.waitForEvent('domcontentloaded'),
      browserWindow.evaluate((win: BrowserWindow) =>
        win.webContents.send('command', 'window:reload')
      ),
    ]);
    await startup.locator('.item-compose').waitFor();

    await quoteThread(startup, 0, 'r');
    await quoteThread(startup, 1, 'f');
    expect(await deferredPackagesActive(startup)).toBe(false);

    await startup.evaluate(() => (window as any).activateDeferredPackages());
    await expect.poll(() => deferredPackagesActive(startup)).toBe(true);
    await quoteThread(startup, 2, 'r');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
