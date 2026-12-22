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

type Side = readonly [text: string, side: 'left' | 'right'];

/** Drags between the edges of two texts, with the text at each end found when it is reached. */
async function drag(page: Page, from: Side, to: Side) {
  const point = ([text, side]: Side) =>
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
          const { left, right, top, bottom } = range.getBoundingClientRect();
          return { x: side === 'left' ? left + 1 : right - 1, y: (top + bottom) / 2 };
        }
        throw new Error(`No ${text}`);
      },
      { text, side }
    );
  const start = await point(from);
  const end = await point(to);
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

for (const [name, from, to] of [
  ['down from', ['Budget', 'left'], ['the limit.', 'right']],
  ['up to', ['the limit.', 'right'], ['Budget', 'left']],
] as const) {
  test(`dragging ${name} a heading copies and cuts its marker`, async ({ page }) => {
    await mountEditor(page, budget);
    await drag(page, from, to);
    const selected = await marked(page);
    expect(await press(page, 'c')).toBe(covered);
    expect(await press(page, 'x')).toBe(covered);
    expect(await source(page)).toBe(budget.replace(covered, ''));
    await expectFaithful(page);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(selected);
  });
}

test('dragging from the middle of a heading copies only what is highlighted', async ({ page }) => {
  await mountEditor(page, budget);
  await drag(page, ['get', 'left'], ['We are', 'right']);
  const partial = budget.slice(budget.indexOf('get'), budget.indexOf(' **190'));
  expect(await press(page, 'c')).toBe(partial);
  expect(await press(page, 'x')).toBe(partial);
  expect(await source(page)).toBe(budget.replace(partial, ''));
});
