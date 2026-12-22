import { expect, test, type Page } from '@playwright/test';
import { mountEditor, paintedCaret, select, selectedRange } from './editor-helpers.ts';

/** Presses a key and tells which line of the draft the cursor is on, and where the caret shows. */
async function press(page: Page, key: string, draft: string) {
  await page.keyboard.press(key);
  const { head } = await selectedRange(page);
  return { line: draft.slice(0, head).split('\n').length - 1, caret: await paintedCaret(page) };
}

for (const draft of [
  'Alpha\n\nBravo',
  'Alpha\n\n# Bravo\n\n- Charlie\n\n> Delta\n>\n> > Echo\n>\n> Foxtrot\n\n---\n\nGolf',
])
  test(`Down and Up show the caret on every line of ${JSON.stringify(draft)}`, async ({ page }) => {
    await mountEditor(page, draft);
    await select(page, `|${draft}`);
    const last = draft.split('\n').length - 1;
    const down = [];
    for (let line = 1; line <= last; line++) down.push(await press(page, 'ArrowDown', draft));
    const up = [];
    for (let line = last; line > 0; line--) up.unshift(await press(page, 'ArrowUp', draft));

    expect(down.map(({ line }) => line)).toEqual(down.map((_, i) => i + 1));
    expect(up.map(({ line }) => line)).toEqual(up.map((_, i) => i));
    for (const stops of [down, up]) {
      const tops = stops.map(({ caret }) => caret?.top);
      expect(tops).not.toContain(undefined);
      for (const [i, top] of tops.slice(1).entries()) expect(top! - tops[i]!).toBeGreaterThan(5);
    }
  });
