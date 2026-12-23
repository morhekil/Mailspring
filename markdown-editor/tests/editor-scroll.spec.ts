import { expect, test, type Page } from '@playwright/test';
import { body, mod, mountEditor, selectRange, source } from './editor-helpers.ts';

const paragraphs = (count: number) =>
  Array.from({ length: count }, (_, i) => `Paragraph ${i}`).join('\n\n');

/** Mounts a draft in a pane that is 200px high and scrolls. */
async function mountInPane(page: Page, draft: string) {
  await mountEditor(page, draft);
  await page
    .locator('#host')
    .evaluate((host: HTMLElement) => (host.style.cssText = 'height:200px;overflow-y:auto'));
}

const scrollTop = (page: Page) => page.locator('#host').evaluate((host) => host.scrollTop);

/** How far the cursor is outside the pane. */
const outside = (page: Page) =>
  page.locator('#host').evaluate((host) => {
    const { focusNode, focusOffset } = getSelection()!;
    const range = document.createRange();
    range.setStart(focusNode!, focusOffset);
    const cursor =
      range.getClientRects()[0] ??
      (focusNode!.childNodes[focusOffset] as HTMLElement).getBoundingClientRect();
    const pane = host.getBoundingClientRect();
    return Math.round(Math.max(0, pane.top - cursor.top, cursor.bottom - pane.bottom));
  });

test('new lines at the end of a pane scroll it', async ({ page }) => {
  await mountInPane(page, paragraphs(3));
  await page.evaluate(() => window.editor.focusEnd());
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Enter');
    expect(await outside(page)).toBe(0);
  }
  expect(await scrollTop(page)).toBeGreaterThan(0);
  await page.keyboard.type('- item');
  expect(await outside(page)).toBe(0);
});

test('undo scrolls back to what it changes', async ({ page }) => {
  await mountInPane(page, paragraphs(40));
  await selectRange(page, 9);
  await page.keyboard.type('x');
  await page.locator('#host').evaluate((host) => (host.scrollTop = 1000));
  await page.keyboard.press(`${mod}+z`);
  expect(await source(page)).toBe(paragraphs(40));
  expect(await outside(page)).toBe(0);
});

test('typing leaves the scroll position alone while the cursor is in view', async ({ page }) => {
  await mountInPane(page, paragraphs(40));
  await page.locator('#host').evaluate((host) => (host.scrollTop = 500));
  const { x, y, height } = (await page.locator('#host').boundingBox())!;
  await page.mouse.click(x + 40, y + height / 2);
  const before = await scrollTop(page);
  await page.keyboard.type('**typed** text');
  expect(await body(page).innerText()).toContain('typed');
  expect(await scrollTop(page)).toBe(before);
});

test('typing measures a visible caret once across its scroll ancestors', async ({ page }) => {
  await mountInPane(page, paragraphs(40));
  await selectRange(page, 5);
  const measurements = await page.evaluateHandle(() => {
    const measure = Range.prototype.getClientRects;
    const observed = { count: 0 };
    Range.prototype.getClientRects = function () {
      observed.count++;
      return measure.call(this);
    };
    return observed;
  });
  await page.keyboard.type('x');
  expect(await measurements.evaluate(({ count }) => count)).toBe(1);
  expect(await scrollTop(page)).toBe(0);
  expect(await outside(page)).toBe(0);
  expect(await source(page)).toBe('Paragx' + paragraphs(40).slice(5));
});

test('scrolling the inner pane brings the caret into view in the outer pane too', async ({
  page,
}) => {
  await mountInPane(page, paragraphs(40));
  await page.locator('#host').evaluate((host) => {
    const outer = document.createElement('div');
    outer.id = 'outer';
    outer.style.cssText = 'height:100px;overflow-y:auto';
    host.before(outer);
    outer.append(host);
  });
  await page.evaluate(() => window.editor.focusEnd());
  expect(await scrollTop(page)).toBeGreaterThan(0);
  expect(await outside(page)).toBe(0);
  const outer = await page.locator('#outer').evaluate((pane) => {
    const { focusNode, focusOffset } = getSelection()!;
    const range = document.createRange();
    range.setStart(focusNode!, focusOffset);
    const cursor = range.getClientRects()[0];
    return { top: pane.scrollTop, below: cursor.bottom - pane.getBoundingClientRect().bottom };
  });
  expect(outer.top).toBeGreaterThan(0);
  expect(outer.below).toBeLessThanOrEqual(0);
});

test('finishing bold text above another line leaves the scroll position alone', async ({
  page,
}) => {
  const draft = paragraphs(40);
  await mountInPane(page, draft);
  await selectRange(page, draft.indexOf('\nParagraph 20'));
  await page.keyboard.type('**typed*');
  const before = await scrollTop(page);
  await page.keyboard.type('*');
  expect(await scrollTop(page)).toBe(before);
});

test('coming back from another field shows the cursor again', async ({ page }) => {
  await mountInPane(page, paragraphs(40));
  await page.evaluate(() => document.body.append(document.createElement('input')));
  await page.locator('#after').evaluate((button) => button.remove());
  await page.evaluate(() => window.editor.focusEnd());
  const before = await scrollTop(page);
  await page.locator('input').click();
  await page.keyboard.press('Shift+Tab');
  expect(await outside(page)).toBe(0);
  expect(await scrollTop(page)).toBe(before);
});
