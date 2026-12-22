import { expect, test, type Page } from '@playwright/test';
import { body, expectFaithful, marked, mountEditor, select } from './editor-helpers.ts';

/** Where the first letter of `Charlie` starts. */
const left = (page: Page) =>
  body(page).evaluate((root) => {
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (texts.nextNode() && !texts.currentNode.textContent!.includes('Charlie'));
    const range = document.createRange();
    const start = texts.currentNode.textContent!.indexOf('Charlie');
    range.setStart(texts.currentNode, start);
    range.setEnd(texts.currentNode, start + 1);
    return range.getBoundingClientRect().left;
  });

/** The items and quotes drawn around the word `Bravo`, from the outside in. */
const around = (page: Page) =>
  body(page).evaluate((root) => {
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (texts.nextNode() && !texts.currentNode.textContent!.includes('Bravo'));
    const path: string[] = [];
    let element = texts.currentNode.parentElement!;
    for (; element !== root; element = element.parentElement!)
      if (/^(LI|BLOCKQUOTE)$/.test(element.tagName)) path.unshift(element.tagName.toLowerCase());
    return path.join(' ');
  });

for (const [name, draft, ...steps] of [
  [
    'Enter keeps text in its quote in a list item, and Backspace takes only the new lines',
    '- > Alpha\n  > |Bravo\n- Charlie',
    ['Enter', '- > Alpha\n  > \n  > |Bravo\n- Charlie', 'li blockquote'],
    ['Enter', '- > Alpha\n  > \n  > \n  > |Bravo\n- Charlie', 'li blockquote'],
    ['Backspace', '- > Alpha\n  > \n  > |Bravo\n- Charlie', 'li blockquote'],
    ['Backspace', '- > Alpha\n  > |Bravo\n- Charlie', 'li blockquote'],
    ['Backspace', '- > Alpha|Bravo\n- Charlie', 'li blockquote'],
  ],
  [
    'Backspace takes a line out of the quotes in a list item before it joins the item',
    '- Alpha\n  > |Bravo\n- Charlie',
    ['Backspace', '- Alpha\n  |Bravo\n- Charlie', 'li'],
    ['Backspace', '- Alpha|Bravo\n- Charlie', 'li'],
  ],
  [
    'Enter on an empty quoted item removes its bullet, then its quote',
    '> - Alpha\n> - Bravo\n> - |',
    ['Enter', '> - Alpha\n> - Bravo\n> |', 'blockquote li'],
    ['Enter', '> - Alpha\n> - Bravo\n\n|', 'blockquote li'],
  ],
  [
    'Backspace takes an item below a quote out of the list and not into the quote',
    '> Alpha\n- |Bravo',
    ['Backspace', '> Alpha\n|Bravo', ''],
    ['Backspace', '> Alpha|Bravo', 'blockquote'],
  ],
] as [string, string, ...[key: string, expected: string, path: string][]][])
  test(name, async ({ page }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    for (const [key, expected, path] of steps) {
      await page.keyboard.press(key);
      expect(await marked(page)).toBe(expected);
      expect(await around(page), expected).toBe(path);
      await expectFaithful(page);
    }
  });

test('text typed after leaving a quoted item is beside its bullet and not in it', async ({
  page,
}) => {
  await mountEditor(page, '> Charlie\n>\n> - Alpha');
  const quoted = await left(page);
  await mountEditor(page, '> - Alpha\n> - ');
  await select(page, '> - Alpha\n> - |');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Charlie Bravo');
  expect(await marked(page)).toBe('> - Alpha\n> Charlie Bravo|');
  expect(await around(page)).toBe('blockquote');
  expect(await left(page)).toBeCloseTo(quoted, 0);
  await expectFaithful(page);
});
