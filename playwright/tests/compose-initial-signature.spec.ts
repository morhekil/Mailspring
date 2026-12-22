import fs from 'fs';
import path from 'path';
import { expect, Page, test } from '@playwright/test';
import {
  closeApp,
  closeComposerWindows,
  launchApp,
  openThread,
  prepareTestConfigDir,
  threadSubject,
  waitForMainWindow,
} from '../helpers';

function profileWithSignature() {
  const dir = prepareTestConfigDir();
  const file = path.join(dir, 'config.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config['*'].signatures = {
    startup: { id: 'startup', title: 'Startup', body: '<div>Startup signature</div>' },
  };
  config['*'].defaultSignatures = { 'account1@example.test': 'startup' };
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  return dir;
}

/** The reply draft open in this window, which belongs to the thread on screen. */
const openReplyBody = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => {
    const app = window as any;
    const threadId = app.$m.MessageStore.threadId();
    return Object.values(app.$m.DraftStore._draftSessions)
      .map((session: any) => session.draft())
      .find((draft) => draft?.replyToHeaderMessageId && draft.threadId === threadId)?.body;
  });

async function replyTo(page: Page, thread: number) {
  await openThread(page, thread);
  await expect(page.locator('#message-list .message-subject')).toContainText(
    await threadSubject(page, thread)
  );
  await page.keyboard.press('r');
  await expect.poll(() => openReplyBody(page)).toBeDefined();
  return openReplyBody(page);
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

test('replies carry the default signature from the moment the workspace opens', async () => {
  const { electronApp, configDir } = await launchApp(profileWithSignature());
  try {
    await electronApp.context().addInitScript(holdDeferredPackages);
    const startup = await waitForMainWindow(electronApp);
    await startup.reload();
    await startup.locator('.item-compose').waitFor();

    expect(await replyTo(startup, 0)).toContain('<signature id="startup">');
    expect(await deferredPackagesActive(startup)).toBe(false);

    await startup.evaluate(() => (window as any).activateDeferredPackages());
    expect(await deferredPackagesActive(startup)).toBe(true);
    expect(await replyTo(startup, 1)).toContain('<signature id="startup">');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
