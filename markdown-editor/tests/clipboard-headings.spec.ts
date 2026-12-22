import { expect, test, type Page } from '@playwright/test';
import { body, expectFaithful, marked, mod, mountEditor, source } from './editor-helpers.ts';

const budget = [
  'Before the table.',
  '',
  '## Budget',
  '',
  '| Item | Estimate |',
  '| :--- | ---: |',
  '| Venue | 2,400 |',
  '',
  'We are **190 under** the limit.',
  '',
  'After it.',
].join('\n');
const covered = budget.slice(budget.indexOf('##'), budget.indexOf('\n\nAfter'));

type Side = readonly [text: string, side: 'left' | 'right' | 'past'];

/** The first visible place where a text is drawn. */
const point = (page: Page, [text, side]: Side) =>
  body(page).evaluate(
    (root, { text, side }) => {
      const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (nodes.nextNode()) {
        const node = nodes.currentNode as Text;
        const at = node.data.indexOf(text);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + text.length);
        const { left, right, top, bottom, width } = range.getBoundingClientRect();
        const x = { left: left + 1, right: right - 1, past: right + 80 }[side];
        if (width) return { x, y: (top + bottom) / 2 };
      }
      throw new Error(`"${text}" is not visible`);
    },
    { text, side }
  );

async function click(page: Page, at: Side, clickCount = 1) {
  const { x, y } = await point(page, at);
  await page.mouse.click(x, y, { clickCount, delay: 10 });
}

async function drag(page: Page, from: Side, to: Side) {
  const start = await point(page, from);
  const end = await point(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

async function press(page: Page, key: 'c' | 'x'): Promise<string> {
  await page.evaluate(() => navigator.clipboard.writeText('nothing was copied'));
  await page.keyboard.press(`${mod}+${key}`);
  return page.evaluate(() => navigator.clipboard.readText());
}

/** The text under the browser's highlight. Hidden Markdown is left out. */
const highlighted = (page: Page) => page.evaluate(() => getSelection()!.toString());

/** Marks a part of the draft as selected, from its end if `isBackward`. */
const select = (part: string, isBackward = false) =>
  budget.replace(part, isBackward ? `|${part}^` : `^${part}|`);

const before = 'Before the table.';
const table = covered.slice(0, covered.indexOf('\n\nWe are') + 1);

for (const [name, from, to, part, isBackward] of [
  ['down from', ['Budget', 'left'], ['the limit.', 'right'], covered, false],
  ['up to', ['the limit.', 'right'], ['Budget', 'left'], covered, true],
  [
    'from above to the end of',
    [before, 'left'],
    ['Budget', 'right'],
    `${before}\n\n## Budget`,
    false,
  ],
  ['up from the end of', ['Budget', 'right'], [before, 'left'], `${before}\n\n## Budget`, true],
  ['past the table below', ['Budget', 'left'], ['2,400', 'past'], table, false],
] as const) {
  test(`dragging ${name} a heading highlights, copies and cuts its marker`, async ({ page }) => {
    await mountEditor(page, budget);
    await drag(page, from, to);
    expect(await marked(page)).toBe(select(part, isBackward));
    expect(await highlighted(page)).toContain('## Budget');
    expect(await press(page, 'c')).toBe(part);
    expect(await press(page, 'x')).toBe(part);
    expect(await source(page)).toBe(budget.replace(part, ''));
    await expectFaithful(page);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(select(part, isBackward));
  });
}

for (const [name, draft, text, part] of [
  ['a closing marker', '## Budget ##\n\nAfter', 'Budget', '## Budget ##\n\nAfter'],
  ['bold text', '## **Budget**\n\nAfter', 'Budget', '## **Budget**\n\nAfter'],
  ['an underline', 'Budget\n---\n\nAfter', 'Budget', 'Budget\n---\n\nAfter'],
  ['a quote around it', '> ## Budget\n\nAfter', 'Budget', '## Budget\n\nAfter'],
] as const) {
  test(`dragging from a heading with ${name} highlights what it copies`, async ({ page }) => {
    for (const isShown of [false, true]) {
      await mountEditor(page, draft);
      if (isShown) await click(page, [text, 'left']);
      // A click right after another one would count as a double click.
      await page.waitForTimeout(isShown ? 600 : 0);
      await drag(page, [text, 'left'], ['After', 'right']);
      expect(await marked(page)).toBe(draft.replace(part, `^${part}|`));
      expect(await press(page, 'c')).toBe(part);
    }
  });
}

test('dragging up to a heading that ends in a marker takes both', async ({ page }) => {
  const draft = 'Before\n\n## Budget ##\n\nAfter';
  await mountEditor(page, draft);
  await drag(page, ['Before', 'left'], ['Budget', 'right']);
  expect(await marked(page)).toBe('^Before\n\n## Budget ##|\n\nAfter');
  expect(await press(page, 'x')).toBe('Before\n\n## Budget ##');
});

for (const [name, from, to, part] of [
  ['the middle of a heading', ['get', 'left'], ['We are', 'right'], ['get', ' **190']],
  ['above to the middle of a heading', [before, 'left'], ['Bud', 'right'], [before, 'get']],
] as const) {
  test(`dragging from ${name} takes only what is highlighted`, async ({ page }) => {
    await mountEditor(page, budget);
    await drag(page, from, to);
    const partial = budget.slice(budget.indexOf(part[0]), budget.indexOf(part[1]));
    expect(await marked(page)).toBe(select(partial));
    expect(await press(page, 'c')).toBe(partial);
    expect(await press(page, 'x')).toBe(partial);
    expect(await source(page)).toBe(budget.replace(partial, ''));
  });
}

test('typing over the text of a heading keeps the heading', async ({ page }) => {
  await mountEditor(page, budget);
  await click(page, ['Budget', 'left'], 2);
  expect(await marked(page)).toBe(select('Budget'));
  expect(await press(page, 'c')).toBe('## Budget');
  await page.keyboard.type('Costs');
  expect(await source(page)).toBe(budget.replace('Budget', 'Costs'));
});

test('extending a selection past a heading with the keyboard copies its marker', async ({
  page,
}) => {
  await mountEditor(page, budget);
  await click(page, ['Budget', 'left']);
  for (let i = 0; i < 7; i++) await page.keyboard.press('Shift+ArrowDown');
  expect(await press(page, 'c')).toMatch(/^## Budget\n\n\| Item/);
});

test('Shift and a click past a heading highlights its marker', async ({ page }) => {
  await mountEditor(page, budget);
  await click(page, ['Budget', 'left']);
  await page.keyboard.down('Shift');
  await click(page, ['the limit.', 'right']);
  await page.keyboard.up('Shift');
  expect(await marked(page)).toBe(select(covered));
  expect(await press(page, 'c')).toBe(covered);
});

test('a heading in a read-only editor is copied with its marker', async ({ page }) => {
  await mountEditor(page, budget, { readOnly: true });
  await drag(page, ['Budget', 'left'], ['the limit.', 'right']);
  expect(await press(page, 'c')).toBe(covered);
});

test('dragging from the Budget heading of the reply sample takes its marker', async ({ page }) => {
  await page.goto('/#reply');
  // The heading and the paragraph after its table have to be on the screen for the mouse.
  await body(page).locator('hr, .md-rule').last().scrollIntoViewIfNeeded();
  await drag(page, ['Budget', 'left'], ['printer replies.', 'right']);
  expect(await highlighted(page)).toMatch(/^## Budget/);
  const copied = await press(page, 'c');
  expect(copied).toMatch(/^## Budget\n\n\| Item[^]*printer replies\.$/);
  expect(await body(page).evaluate((root) => root.textContent)).toContain(copied);
});
