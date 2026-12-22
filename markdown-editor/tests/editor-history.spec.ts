import { expect, test, type Page } from '@playwright/test';
import {
  body,
  expectFaithful,
  marked,
  mod,
  mountEditor,
  select,
  source,
} from './editor-helpers.ts';

const changes = (page: Page) => page.evaluate(() => window.changes);

test('undo and redo restore the source and the selection, and report each change', async ({
  page,
}) => {
  await mountEditor(page, 'one **two** three');
  await select(page, 'one **|two^** three');
  await page.keyboard.type('2');
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('one **|two^** three');
  await page.keyboard.press(`${mod}+Shift+z`);
  expect(await marked(page)).toBe('one **2|** three');
  expect(await changes(page)).toEqual(['one **2** three', 'one **two** three', 'one **2** three']);
  await expectFaithful(page);
});

test('the undo command from a menu works like the key', async ({ page }) => {
  await mountEditor(page, 'one');
  await select(page, 'one|');
  await page.keyboard.type(' two');
  const command = (inputType: string) =>
    body(page).evaluate(
      (root, inputType) =>
        root.dispatchEvent(new InputEvent('beforeinput', { inputType, cancelable: true })),
      inputType
    );
  await command('historyUndo');
  expect(await source(page)).toBe('one');
  await command('historyRedo');
  expect(await source(page)).toBe('one two');
});

test('undo without an edit changes nothing and stays in the editor', async ({ page }) => {
  await mountEditor(page, 'one');
  await select(page, 'one|');
  const reached = page.evaluate(
    () =>
      new Promise((resolve) =>
        window.addEventListener('keydown', (event) => {
          if (event.key === 'z') resolve(event.defaultPrevented);
        })
      )
  );
  await page.keyboard.press(`${mod}+z`);
  expect(await reached).toBe(true);
  expect(await changes(page)).toEqual([]);
});

test('sending the current text again keeps the history, a new text clears it', async ({ page }) => {
  await mountEditor(page, 'one');
  await select(page, 'one|');
  await page.keyboard.type(' two');
  await page.evaluate(() => window.editor.replaceDocument('one two'));
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('one|');
  await page.evaluate(() => window.editor.replaceDocument('o'));
  expect(await marked(page)).toBe('o|');
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+Shift+z`);
  expect(await marked(page)).toBe('o|');
  expect(await changes(page)).toEqual(['one ', 'one t', 'one tw', 'one two', 'one']);
});
