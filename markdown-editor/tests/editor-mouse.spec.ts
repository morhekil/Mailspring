import { expect, test, type Page } from '@playwright/test';
import { marked, mountEditor, selectedRange, shown } from './editor-helpers.ts';

/** The middle of the first visible place where a text is drawn. */
const middleOf = (page: Page, text: string) =>
  page.evaluate((text) => {
    const nodes = document.createTreeWalker(
      document.querySelector('[role=textbox]')!,
      NodeFilter.SHOW_TEXT
    );
    while (nodes.nextNode()) {
      const start = (nodes.currentNode as Text).data.indexOf(text);
      if (start === -1) continue;
      const range = document.createRange();
      range.setStart(nodes.currentNode, start);
      range.setEnd(nodes.currentNode, start + text.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      if (width) return { x: x + width / 2, y: y + height / 2 };
    }
    throw new Error(`"${text}" is not visible`);
  }, text);

async function click(page: Page, text: string, clickCount: number) {
  const { x, y } = await middleOf(page, text);
  await page.mouse.click(x, y, { clickCount, delay: 10 });
}

for (const [draft, text, selected] of [
  ['a **three no bold** b', 'no', 'a **three ^no| bold** b'],
  ['a **no** b', 'no', 'a **^no|** b'],
  [
    '**i** of [a no label](https://example.com) b',
    'no',
    '**i** of [a ^no| label](https://example.com) b',
  ],
  ['## A no heading\n\nb', 'no', '## A ^no| heading\n\nb'],
  ['a\n\n```js\nno = 1\n```\n\nb', 'no', 'a\n\n```js\n^no| = 1\n```\n\nb'],
  ['> a\n> - b `no` c', 'no', '> a\n> - b `^no|` c'],
]) {
  test(`double-clicking a word in ${JSON.stringify(draft)} selects that word`, async ({ page }) => {
    await mountEditor(page, draft);
    await click(page, text, 2);
    expect(await marked(page)).toBe(selected);
  });
}

for (const [draft, text, selected] of [
  [
    'a\n\n- see **x** and [l](https://example.com) too\n- c',
    'x',
    'a\n\n- ^see **x** and [l](https://example.com) too|\n- c',
  ],
  ['one\ntwo\nthree', 'two', 'one\n^two|\nthree'],
  ['> one **x** two\n\nb', 'x', '> ^one **x** two|\n\nb'],
  ['a\n\n```\none x\ntwo\n```\n\nb', 'x', 'a\n\n```\n^one x|\ntwo\n```\n\nb'],
]) {
  test(`triple-clicking ${JSON.stringify(draft)} selects one line`, async ({ page }) => {
    await mountEditor(page, draft);
    await click(page, text, 3);
    expect(await marked(page)).toBe(selected);
  });
}

test('T5.2 triple-clicking an item shows its inline markers and keeps the bullet', async ({
  page,
}) => {
  await mountEditor(page, 'a\n\n- see **x** and [l](https://example.com)\n- c');
  await click(page, 'x', 3);
  expect(await shown(page)).toContain('see **x** and [l](https://example.com)');
  expect(await shown(page)).not.toContain('- see');
});

test('the text stays still under a drag and the markers show when it ends', async ({ page }) => {
  await mountEditor(page, 'one **two** three\n\n- a [link](https://example.com) here');
  const from = await middleOf(page, 'here');
  const to = await middleOf(page, 'two');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  expect(await shown(page)).not.toMatch(/[*[\]()]/);
  await page.mouse.up();
  expect(await marked(page)).toBe('one **tw|o** three\n\n- a [link](https://example.com) he^re');
  expect(await shown(page)).toContain('**two**');
  expect(await shown(page)).toContain('[link](https://example.com)');
});

test('the menu key and the context menu end a held click', async ({ page }) => {
  await mountEditor(page, 'one **two** three');
  const { x, y } = await middleOf(page, 'two');
  await page.mouse.click(x, y, { button: 'right' });
  await page.keyboard.press('ArrowRight');
  expect(await shown(page)).toContain('**two**');
});

test('clicking and dragging in blank space select only what they reach', async ({ page }) => {
  const draft = 'First para\n\nSecond para\n\nThird para';
  await mountEditor(page, draft);
  const second = (await page.getByText('Second para').boundingBox())!;
  const third = (await page.getByText('Third para').boundingBox())!;
  const below = { x: third.x + 100, y: third.y + third.height + 8 };
  const gap = { x: second.x + 60, y: second.y - 6 };

  for (const { x, y } of [gap, below]) {
    await page.mouse.click(x, y);
    const { anchor, head } = await selectedRange(page);
    expect(anchor).toBe(head);
  }

  await page.mouse.move(gap.x, gap.y);
  await page.mouse.down();
  await page.mouse.move(second.x + 20, second.y + 12, { steps: 4 });
  await page.mouse.up();
  expect((await selectedRange(page)).anchor).toBeGreaterThan(0);

  await page.mouse.move(below.x, below.y);
  await page.mouse.down();
  await page.mouse.move(third.x, third.y + 12, { steps: 4 });
  await page.mouse.up();
  expect(await selectedRange(page)).toEqual({
    anchor: draft.length,
    head: draft.indexOf('Third'),
  });
});
