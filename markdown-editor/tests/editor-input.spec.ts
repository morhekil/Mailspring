import { expect, test } from '@playwright/test';
import {
  body,
  expectFaithful,
  marked,
  mod,
  mountEditor,
  select,
  selectRange,
  shown,
  source,
} from './editor-helpers.ts';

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

test('Enter, Backspace and Delete edit the source', async ({ page }) => {
  await mountEditor(page, 'one,two');
  await select(page, 'one,|two');
  await page.keyboard.press('Enter');
  expect(await marked(page)).toBe('one,\n|two');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('one|two');
  await page.keyboard.press('Delete');
  expect(await marked(page)).toBe('one|wo');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('one|o');
  await expectFaithful(page);
});

test('a word is deleted up to the formatting around it', async ({ page }) => {
  await mountEditor(page, 'one **two three**');
  await select(page, 'one **two three|**');
  await page.keyboard.press(process.platform === 'darwin' ? 'Alt+Backspace' : 'Control+Backspace');
  expect(await marked(page)).toBe('one **two |**');
});

test('copy, cut and paste carry the source', async ({ page }) => {
  await mountEditor(page, 'one **two** three');
  await select(page, 'on^e **two** t|hree');
  await page.keyboard.press(`${mod}+c`);
  expect(await marked(page)).toBe('on^e **two** t|hree');
  await page.keyboard.press(`${mod}+x`);
  expect(await marked(page)).toBe('on|hree');
  await page.keyboard.press(`${mod}+v`);
  await page.keyboard.press(`${mod}+v`);
  expect(await marked(page)).toBe('one **two** te **two** t|hree');
  await expectFaithful(page);
});

test('dragging a selection moves its source', async ({ page }) => {
  await mountEditor(page, 'one two\n\nthree');
  await page.getByText('one').dblclick({ position: { x: 5, y: 10 } });
  expect(await marked(page)).toBe('^one| two\n\nthree');
  const box = (await page.getByText('three').boundingBox())!;
  await page.mouse.down();
  // Moving at once would start a new selection. macOS needs the button held to drag text.
  await page.waitForTimeout(250);
  await page.mouse.move(box.x + 60, box.y + 4, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => marked(page)).toBe(' two\n\nthree^one|');
});

test('no input reaches the text without the editor', async ({ page }) => {
  await mountEditor(page, 'one two');
  await select(page, '^one| two');
  for (const key of ['u', 'b', 'i']) await page.keyboard.press(`${mod}+${key}`);
  await expect(body(page).locator('u, b, i')).toHaveCount(0);
  await expectFaithful(page);
});

test('the clipboard uses a selection that the browser has not announced yet', async ({ page }) => {
  await mountEditor(page, 'one **two** three');
  await select(page, '|one **two** three');
  const copied = await page.evaluate(() => {
    const root = document.querySelector('[role=textbox]')!;
    const give = (type: string, text = '') => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      root.dispatchEvent(
        new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true })
      );
      return clipboardData.getData('text/plain');
    };
    getSelection()!.selectAllChildren(root);
    const all = give('copy');
    getSelection()!.selectAllChildren(root.querySelector('strong')!);
    const bold = give('cut');
    getSelection()!.selectAllChildren(root);
    give('paste', 'new');
    return [all, bold];
  });
  expect(copied).toEqual(['one **two** three', '**two**']);
  expect(await page.evaluate(() => window.changes)).toEqual(['one  three', 'new']);
});

for (const [draft, retyped] of [
  ['^Hi| Maya', 'Hello| Maya'],
  ['- ^Hi| Maya', '- Hello| Maya'],
  ['one\n\n> ^Hi| Maya', 'one\n\n> Hello| Maya'],
  ['one\n^two| three', 'one\nHello| three'],
]) {
  test(`retyping the first word of ${JSON.stringify(draft)}`, async ({ page }) => {
    await mountEditor(page, draft.replace(/[\^|]/g, ''));
    await select(page, draft);
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(50);
    await page.keyboard.type('Hello');
    expect(await marked(page)).toBe(retyped);
    await expectFaithful(page);
  });
}

test('undo selects the hidden syntax that was selected before', async ({ page }) => {
  await mountEditor(page, '- one\n\ntwo');
  await body(page).focus();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.type('x');
  expect(await source(page)).toBe('x');
  await page.keyboard.press(`${mod}+z`);
  await page.waitForTimeout(50);
  await page.keyboard.type('y');
  expect(await source(page)).toBe('y');
});

for (const how of ['the keyboard', 'a menu'])
  test(`Select All from ${how} takes hidden syntax at both ends`, async ({ page }) => {
    for (const draft of ['- one\n\n**two**', '> one\n\n---', '# a\n\n[b](https://a.test)']) {
      await mountEditor(page, draft);
      await selectRange(page, draft.indexOf('\n\n'));
      if (how === 'a menu') await page.evaluate(() => document.execCommand('selectAll'));
      else await page.keyboard.press(`${mod}+a`);
      await page.keyboard.type('x');
      expect(await source(page)).toBe('x');
      await page.keyboard.press(`${mod}+z`);
      expect(await source(page)).toBe(draft);
    }
  });

for (const key of ['Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowUp', 'Shift+ArrowDown'])
  test(`${key} beside a table does not select the whole draft`, async ({ page }) => {
    const draft = 'Hello\n\n| x |\n| - |\n| y |\n\nBye';
    await mountEditor(page, draft);
    await selectRange(page, draft.indexOf('Bye'));
    for (const next of ['ArrowLeft', 'ArrowLeft', key]) {
      await page.keyboard.press(next);
      await page.waitForTimeout(30);
    }
    await page.keyboard.type('z');
    const left = await source(page);
    expect(left).toContain(key === 'Shift+ArrowUp' ? 'Hello' : 'Hello\n\n| x |');
    expect(left).toContain('Bye');
  });

test('a read-only draft takes focus and can be copied, but shows no markers and takes no edits', async ({
  page,
}) => {
  await mountEditor(page, 'one **two** three', { readOnly: true });
  await page.getByRole('button', { name: 'Before' }).focus();
  await page.keyboard.press('Tab');
  await expect(body(page)).toBeFocused();
  await expect(body(page)).toHaveAttribute('aria-readonly', 'true');
  expect(await body(page).evaluate((root: HTMLElement) => root.isContentEditable)).toBe(false);

  await page.getByText('two').dblclick();
  const copied = await body(page).evaluate((root) => {
    const clipboardData = new DataTransfer();
    root.dispatchEvent(new ClipboardEvent('copy', { clipboardData, cancelable: true }));
    return clipboardData.getData('text/plain');
  });
  expect(copied).toBe('**two**');
  expect(await shown(page)).toBe('one two three');
  await page.keyboard.type('x');
  await page.keyboard.press('Backspace');
  await page.keyboard.press(`${mod}+b`);
  expect(await source(page)).toBe('one **two** three');
  expect(await page.evaluate(() => window.changes)).toEqual([]);
});

test('the cursor is still there when a locked draft is unlocked', async ({ page }) => {
  await mountEditor(page, 'one **two** three');
  await select(page, 'one **tw|o** three');
  await page.evaluate(() => window.editor.setReadOnly(true));
  await expect(body(page)).toBeFocused();
  await expect(body(page)).toHaveAttribute('aria-readonly', 'true');
  await page.keyboard.type('x');
  await page.evaluate(() => window.editor.setReadOnly(false));
  await expect(body(page)).toHaveAttribute('aria-readonly', 'false');
  await page.keyboard.type('y');
  expect(await marked(page)).toBe('one **twy|o** three');
});
