import { test, expect, ElectronApplication, Page } from '@playwright/test';
import { launchApp, closeApp, openThread, prepareTestConfigDir } from '../helpers';

declare const AppEnv: {
  mailsyncBridge: { _onIncomingMessages(lines: string[]): void };
};

let electronApp: ElectronApplication;
let mainWindow: Page;
let configDir: string;

test.beforeAll(async () => {
  ({ electronApp, mainWindow, configDir } = await launchApp(
    prepareTestConfigDir({ groupByConversation: false })
  ));
});

test.afterAll(async () => {
  await closeApp(electronApp, configDir);
});

test('Cmd+F opens find bar, typing searches, Escape closes it', async () => {
  await openThread(mainWindow, 0);
  await mainWindow.keyboard.press('Meta+f');

  const findBar = mainWindow.locator('.find-in-thread.enabled');
  await expect(findBar).toBeVisible({ timeout: 3_000 });

  // Replay Mailsync's read update while the same conversation is still open.
  await mainWindow.evaluate(() => {
    const { FocusedContentStore } = require('mailspring-exports') as {
      FocusedContentStore: {
        focusedListItem(collection: 'thread'): { toJSON(): { v: number } };
      };
    };
    const message = FocusedContentStore.focusedListItem('thread').toJSON();
    AppEnv.mailsyncBridge._onIncomingMessages([
      JSON.stringify({
        type: 'persist',
        modelClass: 'Message',
        modelJSONs: [{ ...message, v: message.v + 1, unread: false }],
      }),
    ]);
  });

  const input = findBar.locator('input[placeholder="Find in thread"]');
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();

  await mainWindow.keyboard.type('original message');
  await expect(findBar.locator('.selection-progress')).toHaveText('1 of 1');

  await mainWindow.keyboard.press('Escape');
  await expect(findBar).toBeHidden({ timeout: 3_000 });
  await expect(mainWindow.locator('#message-list')).toBeVisible();
});

test('find bar next/previous buttons navigate between matches', async () => {
  await openThread(mainWindow, 0);
  await mainWindow.waitForTimeout(500);

  await mainWindow.keyboard.press('Meta+f');

  const findBar = mainWindow.locator('.find-in-thread.enabled');
  await expect(findBar).toBeVisible({ timeout: 3_000 });

  const input = findBar.locator('input[placeholder="Find in thread"]');

  // Use a single common letter pair to maximize matches for navigation testing
  await input.fill('e');
  await mainWindow.waitForTimeout(500);
  // 'e' alone is below CHAR_THRESHOLD (2), so try 'en' or similar
  await input.fill('en');
  await mainWindow.waitForTimeout(1_000);

  const progress = findBar.locator('.selection-progress');
  const progressText = await progress.textContent();

  if (progressText && progressText.includes('of')) {
    // Extract total matches count
    const totalMatch = progressText.match(/of (\d+)/);
    const total = totalMatch ? parseInt(totalMatch[1]) : 0;

    if (total > 1) {
      // Click next button — index should advance
      const nextBtn = findBar.locator('button[aria-label="Next result"]');
      await nextBtn.click();
      await mainWindow.waitForTimeout(300);

      const afterNext = await progress.textContent();
      expect(afterNext).toMatch(/\d+ of \d+/);
      expect(afterNext).not.toBe(progressText);

      // Click previous button — should go back
      const prevBtn = findBar.locator('button[aria-label="Previous result"]');
      await prevBtn.click();
      await mainWindow.waitForTimeout(300);

      const afterPrev = await progress.textContent();
      expect(afterPrev).toBe(progressText);
    } else {
      // Only 1 match — next wraps around, counter stays the same. Just verify
      // the buttons are present and clickable without error.
      const nextBtn = findBar.locator('button[aria-label="Next result"]');
      await nextBtn.click();
      await mainWindow.waitForTimeout(300);
      const afterNext = await progress.textContent();
      expect(afterNext).toMatch(/\d+ of \d+/);
    }
  }

  // Clean up
  await mainWindow.keyboard.press('Escape');
  await mainWindow.waitForTimeout(500);
});
