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
  '- |\n\n- Alpha\n\n\n- Bravo\n\n- ',
  '|North|South\n-|-\nEast|West\n\n---\n\nBravo',
  '```|\nAlpha\n\n\n',
  '> ```|\n> Alpha\n> \n> ',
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

for (const draft of ['> |', '> a\n> |', '> a\n>|\n> b', '> > a\n> > |\n> b', '- > a\n  > |'])
  test(`the caret on a blank quoted line is where its text starts in ${JSON.stringify(draft)}`, async ({
    page,
  }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    const caret = await paintedCaret(page);
    await page.keyboard.type('x');
    await page.keyboard.press('Home');
    expect(caret).toEqual(await paintedCaret(page));
  });

/** The height of the editor, where each block in it starts, and where the caret shows. */
async function look(page: Page) {
  const places = await body(page).evaluate((root) => {
    const { top, height } = root.getBoundingClientRect();
    const blocks = root.querySelectorAll('.md-group > *, blockquote > *, li > *');
    return [height, ...Array.from(blocks, (block) => block.getBoundingClientRect().top - top)];
  });
  return { places, caret: await paintedCaret(page) };
}

/** How much height the editor loses with the focus, which hides the Markdown at the cursor. */
async function lostOnLeaving(page: Page) {
  const height = async () => (await body(page).boundingBox())!.height;
  const focused = await height();
  await body(page).blur();
  const lost = focused - (await height());
  await body(page).focus();
  return lost;
}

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
  ['```\nAlpha|', 'Enter'],
  ['> ```\n> Alpha|', 'Shift+Enter'],
] as const)
  test(`each ${key} shows at once and stays in ${JSON.stringify(draft)}`, async ({ page }) => {
    const at = draft.lastIndexOf('|');
    await mountEditor(page, draft.slice(0, at) + draft.slice(at + 1));
    // A pipe that starts a table cannot mark the cursor.
    await select(page, draft.startsWith('| A') ? 'x'.repeat(at) + '|' : draft);
    const states = [await look(page)];
    const lost = await lostOnLeaving(page);
    for (let i = 1; i <= 5; i++) {
      await page.keyboard.press(key);
      states.push(await look(page));
      const [before, now] = states.slice(-2).map(({ caret }) => caret!.top);
      expect(now - before, `${key} ${i}`).toBeGreaterThan(10);
      expect(await lostOnLeaving(page), `after leaving, ${key} ${i}`).toBe(lost);
    }
    for (const state of states.slice(0, -1).reverse()) {
      await page.keyboard.press('Backspace');
      expect(await look(page)).toEqual(state);
    }
  });
