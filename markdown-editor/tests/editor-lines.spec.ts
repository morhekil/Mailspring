import { expect, test, type Page } from '@playwright/test';
import {
  body,
  expectFaithful,
  marked,
  mod,
  mountEditor,
  paintedCaret,
  select,
  selectedRange,
} from './editor-helpers.ts';

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length - 1;

/** Presses a key and tells which line of the text the cursor is on, and where the caret shows. */
async function press(page: Page, key: string, text: string) {
  await page.keyboard.press(key);
  const { head } = await selectedRange(page);
  return { line: lineAt(text, head), caret: await paintedCaret(page) };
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

for (const markers of [
  ['-', '-', '-'],
  ['1.', '2.', '3.'],
]) {
  const [first, middle, last] = markers;
  const text = `${first} Alpha\n${middle} Bravo\n${last} Charlie`;
  test(`vertical arrows leave the revealed ${middle} list marker in one press`, async ({
    page,
  }) => {
    await mountEditor(page, text);
    for (const [key, line] of [
      ['ArrowDown', 2],
      ['ArrowUp', 0],
    ] as const) {
      await body(page).locator('li').nth(1).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Home');
      expect(await marked(page)).toBe(`${first} Alpha\n|${middle} Bravo\n${last} Charlie`);
      const before = await paintedCaret(page);
      const after = await press(page, key, text);
      expect.soft(after.line, key).toBe(line);
      expect.soft(after.caret, key).not.toBeNull();
      expect.soft(after.caret?.top, key).not.toBe(before?.top);
    }
    await expectFaithful(page);
  });
}

for (const [name, text] of [
  ['at the top level', '```\nAlpha\n\n\n```\n\nBravo'],
  ['in a quote', '> ```\n> Alpha\n>\n>\n> ```\n>\n> Bravo'],
  ['in a list', '- ```\n  Alpha\n\n\n  ```\n\n  Bravo'],
] as const) {
  test(`Up from below a closed fence stops on both trailing blank lines ${name}`, async ({
    page,
  }) => {
    await mountEditor(page, text);
    const start = text.replace('Bravo', '|Bravo');
    await select(page, start);
    const code = body(page).locator('pre');
    const heightInLines = () =>
      code.evaluate((pre) => {
        const line = parseFloat(getComputedStyle(pre).lineHeight);
        return pre.getBoundingClientRect().height / line;
      });
    expect(await heightInLines()).toBeCloseTo(3);
    const lines = [5, 3, 2, 1];
    const stops = [];
    for (const expected of lines) {
      const stop = await press(page, 'ArrowUp', text);
      expect.soft(stop.line).toBe(expected);
      expect.soft(stop.caret).not.toBeNull();
      stops.push(stop.caret?.top);
    }
    // The opening fence appears above the caret when it enters the block.
    for (const [i, top] of stops.slice(2).entries()) expect(top!).toBeLessThan(stops[i + 1]!);
    expect(await heightInLines()).toBeCloseTo(5);

    await select(page, text.replace('Bravo', 'B|ravo'));
    for (const line of lines) {
      await page.keyboard.press('Shift+ArrowUp');
      const { anchor, head } = await selectedRange(page);
      expect(anchor).toBe(text.indexOf('Bravo') + 1);
      expect(lineAt(text, head)).toBe(line);
    }
    const { anchor, head } = await selectedRange(page);
    await page.keyboard.press(`${mod}+c`);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      text.slice(head, anchor)
    );
    await expectFaithful(page);
  });
}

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
