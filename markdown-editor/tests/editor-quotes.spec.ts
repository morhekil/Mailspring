import { expect, test, type Page } from '@playwright/test';
import { body, expectFaithful, marked, mountEditor, select, source } from './editor-helpers.ts';

const reply = `Before

> I'm worried the workshops are too short.
>
> > Last year they ran over by half an hour.
>
> Can we start them earlier?

After`;

/** Where each unbroken border of the outermost quotes starts and ends, next to the text beside it. */
const outerBorders = (page: Page) =>
  body(page).evaluate((root) => {
    const texts = Array.from(root.querySelectorAll('blockquote p'));
    return Array.from(root.querySelectorAll('blockquote'))
      .filter((quote) => !quote.parentElement!.closest('blockquote'))
      .map((quote) => {
        const { top, bottom } = quote.getBoundingClientRect();
        return texts
          .filter((text) => {
            const box = text.getBoundingClientRect();
            return box.top >= top - 1 && box.bottom <= bottom + 1;
          })
          .map((text) => (text as HTMLElement).innerText.replace(/^[> ]+/, '').slice(0, 9));
      });
  });

/** The line that the cursor is on, and every quote around it. */
const linesAtCursor = (page: Page) =>
  body(page).evaluate((root) => {
    const { focusNode } = getSelection()!;
    const element = focusNode instanceof Element ? focusNode : focusNode!.parentElement!;
    const line = element.closest('.md-blank, p')!;
    const quotes = Array.from(root.querySelectorAll('blockquote')).filter((quote) =>
      quote.contains(line)
    );
    return [line, ...quotes].map((box) => {
      const { top, bottom } = box.getBoundingClientRect();
      return { top, bottom };
    });
  });

/** Checks that `depth` borders run beside the whole line that the cursor is on. */
async function expectBordersAtCursor(page: Page, depth: number) {
  const [line, ...quotes] = await linesAtCursor(page);
  expect(line.bottom - line.top).toBeGreaterThan(15);
  expect(quotes).toHaveLength(depth);
  for (const quote of quotes) {
    expect(quote.top).toBeLessThanOrEqual(line.top + 1);
    expect(quote.bottom).toBeGreaterThanOrEqual(line.bottom - 1);
  }
}

/** The page with the cursor elsewhere, so that no marker shows. */
async function resting(page: Page) {
  await body(page).getByText('After').click();
  return body(page).evaluate((root) => {
    const boxes = Array.from(root.querySelectorAll('blockquote, p'), (element) => {
      const { top, left, height } = element.getBoundingClientRect();
      return [element.tagName, top, left, height].map(String).join(' ');
    });
    return [root.innerHTML.replace(/ (class|style)=""/g, ''), ...boxes];
  });
}

const whole = [["I'm worri", 'Last year', 'Can we st']];
const split = [["I'm worri", 'Last year'], ['Can we st']];
const left = [["I'm worri", 'Last year']];

// Enter leaves the quote on an empty line and below one, so there the border parts until Backspace.
for (const [name, cursor, key, borders] of [
  ['at the end of the nested quote', 'half an hour.|', 'Enter', [whole, whole, split]],
  ['at the end of the nested quote', 'half an hour.|', 'Shift+Enter', [whole, whole, whole]],
  ['on the blank line below it', 'half an hour.\n>|', 'Enter', [split, split]],
  ['on the blank line below it', 'half an hour.\n>|', 'Shift+Enter', [whole, whole, whole]],
  ['at the start of the text below that', '> |Can we', 'Enter', [left, left, left]],
  ['at the start of the text below that', '> |Can we', 'Shift+Enter', [whole, whole, whole]],
] as const)
  test(`Backspace takes back each ${key} ${name}, with the border`, async ({ page }) => {
    await mountEditor(page, reply);
    const opened = await resting(page);
    await select(page, reply.replace(cursor.replace('|', ''), cursor));
    const states = [{ text: await marked(page), borders: await outerBorders(page) }];
    expect(states[0].borders).toEqual(whole);

    for (const [i, expected] of borders.entries()) {
      await page.keyboard.press(key);
      states.push({ text: await marked(page), borders: await outerBorders(page) });
      expect(states[i + 1].borders, `after ${key} ${i + 1}`).toEqual(expected);
      const [cursorLine] = states[i + 1].text.match(/^.*\|/m)!;
      await expectBordersAtCursor(page, cursorLine.split('>').length - 1);
    }
    for (const state of states.slice(0, -1).reverse()) {
      await page.keyboard.press('Backspace');
      expect({ text: await marked(page), borders: await outerBorders(page) }).toEqual(state);
    }
    expect(await source(page)).toBe(reply);
    await expectFaithful(page);
    expect(await resting(page)).toEqual(opened);
  });

for (const [draft, depth] of [
  ['> one\n> |', 1],
  ['> one\n>\n>\n> |', 1],
  ['> |', 1],
  ['> |\n\nafter', 1],
  ['> > one\n> > |\n\nafter', 2],
] as const)
  test(`the border runs beside the cursor in ${JSON.stringify(draft)}`, async ({ page }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    await expectBordersAtCursor(page, depth);
  });

test('the border keeps its blank last line when the cursor leaves the quote', async ({ page }) => {
  const draft = '> one\n> |\n\nAfter';
  await mountEditor(page, draft.replace('|', ''));
  await select(page, draft);
  const quote = body(page).locator('blockquote');
  const { height } = (await quote.boundingBox())!;
  expect(height).toBeGreaterThan(2 * 20);
  await body(page).getByText('After').click();
  expect((await quote.boundingBox())!.height).toBe(height);
});
