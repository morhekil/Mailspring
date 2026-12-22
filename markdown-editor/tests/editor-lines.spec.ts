import { expect, test, type Page } from '@playwright/test';
import { body, mountEditor, paintedCaret, select, selectedRange } from './editor-helpers.ts';

/** Presses a key and tells which line of the text the cursor is on, and where the caret shows. */
async function press(page: Page, key: string, text: string) {
  await page.keyboard.press(key);
  const { head } = await selectedRange(page);
  return { line: text.slice(0, head).split('\n').length - 1, caret: await paintedCaret(page) };
}

for (const draft of [
  '|Alpha\n\nBravo',
  '|Alpha\n\n# Bravo\n\n- Charlie\n\n> Delta\n>\n> > Echo\n>\n> Foxtrot\n\n---\n\nGolf',
  '|Alpha\n\n\n\nBravo',
  '|\n\nAlpha\n\n\n',
  '|\n\n\n',
  '|# Alpha\n\n\n## Bravo\n\nCharlie',
  '- |Alpha\n\n  Bravo\n\n\n- Charlie\n\nDelta',
  '- |Alpha\n  - Bravo\n\n  Charlie\n  - Delta\n\n- Echo\n\n\n- Foxtrot',
  '> |Alpha\n>\n>\n> > Bravo\n> >\n>\n> Charlie\n> \n\n\nDelta',
])
  test(`Down and Up show the caret on every line of ${JSON.stringify(draft)}`, async ({ page }) => {
    const text = draft.replace('|', '');
    await mountEditor(page, text);
    await select(page, draft);
    const last = text.split('\n').length - 1;
    const down = [];
    for (let line = 1; line <= last; line++) down.push(await press(page, 'ArrowDown', text));
    const up = [];
    for (let line = last; line > 0; line--) up.unshift(await press(page, 'ArrowUp', text));

    expect(down.map(({ line }) => line)).toEqual(down.map((_, i) => i + 1));
    expect(up.map(({ line }) => line)).toEqual(up.map((_, i) => i));
    for (const stops of [down, up]) {
      const tops = stops.map(({ caret }) => caret?.top);
      expect(tops).not.toContain(undefined);
      for (const [i, top] of tops.slice(1).entries()) expect(top! - tops[i]!).toBeGreaterThan(5);
    }
  });

/** The height of the editor, and where each block in it starts. */
const places = (page: Page) =>
  body(page).evaluate((root) => {
    const { top, height } = root.getBoundingClientRect();
    const blocks = root.querySelectorAll('.md-group > *, blockquote > *, li > *');
    return [height, ...Array.from(blocks, (block) => block.getBoundingClientRect().top - top)];
  });

for (const [draft, key] of [
  ['|', 'Enter'],
  ['|Alpha', 'Enter'],
  ['Al|pha', 'Enter'],
  ['Alpha|', 'Enter'],
  ['Alpha|\n\nBravo', 'Enter'],
  ['Alpha\n|\nBravo', 'Enter'],
  ['Alpha\n\n|Bravo', 'Enter'],
  ['Alpha\n\n\n|\n\nBravo', 'Enter'],
  ['# Alpha|\n\nBravo', 'Enter'],
  ['- Alpha\n|', 'Enter'],
  ['- Alpha\n\n|Bravo', 'Enter'],
  ['| Alpha\n| -\n|\nBravo', 'Enter'],
  ['Alpha\n\n---\n|', 'Enter'],
  ['> Alpha|\n\nBravo', 'Shift+Enter'],
  ['> > Alpha|\n>\n> Bravo', 'Shift+Enter'],
  ['> Alpha\n\n|Bravo', 'Enter'],
] as const)
  test(`each ${key} shows at once and stays in ${JSON.stringify(draft)}`, async ({ page }) => {
    const at = draft.lastIndexOf('|');
    await mountEditor(page, draft.slice(0, at) + draft.slice(at + 1));
    const states = [];
    // A pipe that starts a table cannot mark the cursor.
    await select(page, draft.startsWith('| A') ? 'x'.repeat(at) + '|' : draft);
    states.push({ places: await places(page), caret: await paintedCaret(page) });
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press(key);
      states.push({ places: await places(page), caret: await paintedCaret(page) });
      expect(states[i + 1].caret!.top - states[i].caret!.top, `Enter ${i + 1}`).toBeGreaterThan(10);

      await body(page).blur();
      expect(await places(page), `after leaving, Enter ${i + 1}`).toEqual(states[i + 1].places);
      await body(page).focus();
    }
    for (const state of states.slice(0, -1).reverse()) {
      await page.keyboard.press('Backspace');
      expect({ places: await places(page), caret: await paintedCaret(page) }).toEqual(state);
    }
  });
