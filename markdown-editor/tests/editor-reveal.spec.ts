import { expect, test, type Page } from '@playwright/test';
import {
  body,
  expectFaithful,
  marked,
  mod,
  mountEditor,
  select,
  source,
} from './editor-helpers.ts';

/** The visible text of each block. */
const lines = (page: Page) =>
  body(page).evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>('.md-group > *'), (block) =>
      block.innerText.trim()
    )
  );

test('T3.19 markers show where the cursor is and hide when it leaves', async ({ page }) => {
  await mountEditor(page, 'some **bold** text\n\nother *line*');
  await page.getByText('bold').click();
  expect(await lines(page)).toEqual(['some **bold** text', '', 'other line']);
  await page.getByText('line').click();
  expect(await lines(page)).toEqual(['some bold text', '', 'other *line*']);
  await page.getByRole('button', { name: 'After' }).click();
  expect(await lines(page)).toEqual(['some bold text', '', 'other line']);
  await expectFaithful(page);
});

test('T3.20 text turns bold when the closing marker is typed', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).click();
  await page.keyboard.type('**bold*');
  await expect(body(page).locator('strong')).toHaveCount(0);
  await page.keyboard.type('*');
  await expect(body(page).locator('strong')).toHaveText('**bold**');
  expect(await lines(page)).toEqual(['**bold**']);
  await page.keyboard.type(' on');
  expect(await lines(page)).toEqual(['bold on']);
  expect(await marked(page)).toBe('**bold** on|');
});

test('T3.21 one arrow key press crosses a hidden marker', async ({ page }) => {
  const text = 'end\n\n- one\n- two\n\n## Title';
  await mountEditor(page, text);
  await select(page, 'end\n\n- one|\n- two\n\n## Title');
  await page.keyboard.press('ArrowRight');
  expect(await marked(page)).toBe('end\n\n- one\n- |two\n\n## Title');
  await page.keyboard.press('ArrowLeft');
  expect(await marked(page)).toBe('end\n\n- one|\n- two\n\n## Title');
  expect(await source(page)).toBe(text);
});

test('quote markers show nowhere, with the cursor beside them or with everything selected', async ({
  page,
}) => {
  const text = '> > a\n> b\n>\n> \n> - c';
  await mountEditor(page, text);
  await select(page, `|${text}`);
  for (const key of ['Home', ...Array(8).fill('ArrowRight'), `${mod}+a`]) {
    await page.keyboard.press(key);
    expect(await lines(page), key).not.toContainEqual(expect.stringContaining('>'));
  }
  await expectFaithful(page);
});

test('the cursor stops on every blank line and on a drawn rule', async ({ page }) => {
  const text = 'a\n\n\nb\n\n---\n\nc';
  await mountEditor(page, text);
  await select(page, `|${text}`);
  const stops: string[] = [];
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press('ArrowDown');
    stops.push(await marked(page));
  }
  expect(stops).toEqual([
    'a\n|\n\nb\n\n---\n\nc',
    'a\n\n|\nb\n\n---\n\nc',
    'a\n\n\n|b\n\n---\n\nc',
    'a\n\n\nb\n|\n---\n\nc',
    'a\n\n\nb\n\n---|\n\nc',
    'a\n\n\nb\n\n---\n|\nc',
    'a\n\n\nb\n\n---\n\n|c',
  ]);
});

test('up and down keep their column while syntax appears and disappears', async ({ page }) => {
  await mountEditor(page, 'aaaaaaaaaa\n\n**bb** bbbbbbbb\n\n- cccc\n\ndddddddddd');
  await select(page, 'aaaaaaaaaa|\n\n**bb** bbbbbbbb\n\n- cccc\n\ndddddddddd');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
  expect(await marked(page)).toBe('aaaaaaaaaa\n\n**bb** bbbbbbbb\n\n- cccc\n\ndddddddddd|');
});

test('moving the cursor leaves the DOM nodes it can stand on in place', async ({ page }) => {
  await mountEditor(page, 'one **two** three\n\nfour');
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('.md-editor *')) (el as any).kept = true;
  });
  await page.getByText('two').click();
  await page.keyboard.type('x');
  await page.getByText('four').click();
  const fresh = await body(page).evaluate(
    (root) => [...root.querySelectorAll('*')].filter((el) => !(el as any).kept).length
  );
  expect(fresh).toBe(0);
});

test('select all reveals the whole draft except its bullets', async ({ page }) => {
  await mountEditor(page, '# a\n\n- **b**\n\n```\nc\n```');
  await body(page).focus();
  await page.keyboard.press(`${mod}+a`);
  await expect.poll(() => lines(page)).toEqual(['# a', '', '**b**', '', '```\nc\n```']);
});
