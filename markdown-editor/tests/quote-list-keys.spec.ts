import { expect, test, type Page } from '@playwright/test';
import { body, expectFaithful, marked, mountEditor, select } from './editor-helpers.ts';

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
