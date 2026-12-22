import { expect, test } from '@playwright/test';
import { body, expectFaithful, marked, mountEditor, select, source } from './editor-helpers.ts';

test('typing edits the source at the cursor and reports each change at once', async ({ page }) => {
  await mountEditor(page, 'Hello there');
  await select(page, 'Hello| there');
  await page.keyboard.type(', you');
  expect(await marked(page)).toBe('Hello, you| there');
  await expectFaithful(page);
  expect(await page.evaluate(() => window.changes)).toEqual([
    'Hello, there',
    'Hello,  there',
    'Hello, y there',
    'Hello, yo there',
    'Hello, you there',
  ]);
});

test('typing replaces the selected text', async ({ page }) => {
  await mountEditor(page, 'one two three');
  await select(page, 'one |two^ three');
  await page.keyboard.type('2');
  expect(await marked(page)).toBe('one 2| three');
});

test('typing into an empty draft starts its first paragraph', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).click();
  await page.keyboard.type('Hi');
  expect(await source(page)).toBe('Hi');
  expect(await marked(page)).toBe('Hi|');
});
