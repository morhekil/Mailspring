import { expect, test, type Page } from '@playwright/test';
import { body, marked, mountEditor, selectedRange, shown, source } from './editor-helpers.ts';

/** The first visible place where a text is drawn. */
const boxOf = (page: Page, text: string) =>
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
      const { left, right, top, bottom, width } = range.getBoundingClientRect();
      if (width) return { left, right, middle: (left + right) / 2, y: (top + bottom) / 2 };
    }
    throw new Error(`"${text}" is not visible`);
  }, text);

async function click(page: Page, text: string, clickCount: number) {
  const { middle, y } = await boxOf(page, text);
  await page.mouse.click(middle, y, { clickCount, delay: 10 });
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
  [
    'a\n\n- see **x** and [l](https://example.com)\n- c',
    'x',
    'a\n\n- ^see **x** and [l](https://example.com)|\n- c',
  ],
  ['**x** y *`z`*\n\nb', 'y', '^**x** y *`z`*|\n\nb'],
  ['one\ntwo\nthree', 'two', 'one\n^two|\nthree'],
  ['> one **x** two\n\nb', 'x', '> ^one **x** two|\n\nb'],
  ['> one\n> > two x\n> three', 'x', '> one\n> > ^two x|\n> three'],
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
  const from = await boxOf(page, 'here');
  const to = await boxOf(page, 'two');
  await page.mouse.move(from.middle, from.y);
  await page.mouse.down();
  await page.mouse.move(to.middle, to.y, { steps: 5 });
  expect(await shown(page)).not.toMatch(/[*[\]()]/);
  await page.mouse.up();
  expect(await marked(page)).toBe('one **tw|o** three\n\n- a [link](https://example.com) he^re');
  expect(await shown(page)).toContain('**two**');
  expect(await shown(page)).toContain('[link](https://example.com)');
});

test('the menu key and the context menu end a held click', async ({ page }) => {
  await mountEditor(page, 'one **two** three');
  const { middle, y } = await boxOf(page, 'two');
  await page.mouse.click(middle, y, { button: 'right' });
  await page.keyboard.press('ArrowRight');
  expect(await shown(page)).toContain('**two**');
});

test('clicking and dragging in blank space select only what they reach', async ({ page }) => {
  const draft = 'First para\n\nSecond para\n\nThird para';
  await mountEditor(page, draft);
  await body(page).evaluate((root) => (root.style.height = '300px'));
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

for (const [draft, [startText, startSide], [endText, endSide], selected] of [
  ['one **two**', ['one', 'left'], ['two', 'right'], '^one **two**|'],
  ['one **two**', ['two', 'right'], ['one', 'left'], '|one **two**^'],
  ['one [*b*](https://a.test) c', ['b', 'left'], ['c', 'right'], 'one ^[*b*](https://a.test) c|'],
  ['a **two**', ['a', 'left'], ['two', 'left'], '^a |**two**'],
  ['`one` b **two**', ['one', 'right'], ['two', 'left'], '`one`^ b |**two**'],
  ['a **two**', ['two', 'left'], ['two', 'right'], 'a **^two|**'],
] as const) {
  test(`dragging to ${JSON.stringify(selected)} takes hidden syntax whole or not at all`, async ({
    page,
  }) => {
    await mountEditor(page, draft);
    const start = await boxOf(page, startText);
    const end = await boxOf(page, endText);
    const inside = { left: 1, right: -1 };
    await page.mouse.move(start[startSide] + inside[startSide], start.y);
    await page.mouse.down();
    await page.mouse.move(end[endSide] + inside[endSide], end.y, { steps: 5 });
    await page.mouse.up();
    expect(await marked(page)).toBe(selected);
  });
}

for (const [draft, text, clicked] of [
  ['see [docs](https://a.test)\n\nb', 'docs', 'see [docs](https://a.test)|\n\nb'],
  ['- a ***b***\n- c', 'b', '- a ***b***|\n- c'],
  ['## A **b** ##\n\nc', 'b', '## A **b**| ##\n\nc'],
  ['a\\\nb', 'a', 'a|\\\nb'],
]) {
  test(`clicking behind the line in ${JSON.stringify(draft)}`, async ({ page }) => {
    await mountEditor(page, draft);
    const { right, y } = await boxOf(page, text);
    await page.mouse.click(right + 60, y);
    expect(await marked(page)).toBe(clicked);
    await page.keyboard.type('x');
    expect(await marked(page)).toBe(clicked.replace('|', 'x|'));
  });
}

for (const [place, x, y, typed] of [
  ['in front of quoted text', 1, 0, 'a\n> \n> xquoted'],
  ['on a quote border', -14, 0, 'a\n> \n> xquoted'],
  ['on a blank quoted line', 40, -22, 'a\n> x\n> quoted'],
  ['on the border of a blank quoted line', -14, -22, 'a\n> x\n> quoted'],
] as const)
  test(`typing after a click ${place} leaves the quote markers in front`, async ({ page }) => {
    await mountEditor(page, 'a\n> \n> quoted');
    const text = await boxOf(page, 'quoted');
    await page.mouse.click(text.left + x, text.y + y);
    await page.keyboard.type('x');
    expect(await source(page)).toBe(typed);
  });

test('clicking behind the text of a table cell leaves the bold word', async ({ page }) => {
  const header = '| A wide first column | C |\n|---|---|\n';
  await mountEditor(page, `${header}| **b** | c |`);
  const { right, y } = await boxOf(page, 'b');
  await page.mouse.click(right + 60, y);
  expect(await marked(page)).toBe(`${header}| **b**| | c |`);
});

for (const [draft, past] of [
  ['a **two**', -1],
  ['a **two** b', -1],
  ['a **two** b', 1],
] as const) {
  test(`clicking ${past}px past a bold word in ${JSON.stringify(draft)} stays in it`, async ({
    page,
  }) => {
    await mountEditor(page, draft);
    const { right, y } = await boxOf(page, 'two');
    await page.mouse.click(right + past, y);
    expect(await marked(page)).toBe(draft.replace('two', 'two|'));
  });
}

test('clicking behind a wrapped line keeps the cursor on that line', async ({ page }) => {
  await mountEditor(page, 'aaaa bbbb cccc dddd');
  await page.locator('#host').evaluate((host) => (host.style.width = '5.5em'));
  const first = await boxOf(page, 'aaaa');
  const second = await boxOf(page, 'cccc');
  expect(second.y).toBeGreaterThan(first.y);
  await page.mouse.click((await boxOf(page, 'bbbb')).right + 3, first.y);
  await page.keyboard.press('Home');
  expect(await marked(page)).toBe('|aaaa bbbb cccc dddd');
});
