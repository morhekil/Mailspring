import { expect, test } from '@playwright/test';
import {
  body,
  expectFaithful,
  marked,
  mod,
  mountEditor,
  select,
  source,
} from './editor-helpers.ts';

for (const draft of ['one t|wo', 'one ^two|', 'one **tw|o**', '- one\n- tw|o', '```\nco|de\n```']) {
  test(`T7.4 Tab and Shift+Tab leave ${JSON.stringify(draft)} unchanged`, async ({ page }) => {
    const text = draft.replace(/[\^|]/g, '');
    await mountEditor(page, text);
    for (const [key, control] of [
      ['Tab', 'After'],
      ['Shift+Tab', 'Before'],
    ]) {
      await select(page, draft);
      await page.keyboard.press(key);
      await expect(page.getByRole('button', { name: control })).toBeFocused();
      expect(await source(page)).toBe(text);
    }
    expect(await page.evaluate(() => window.changes)).toEqual([]);
  });
}

test('T7.4 coming back with the keyboard finds the cursor where it was', async ({ page }) => {
  await mountEditor(page, 'one\n\ntwo **three**');
  for (const [leave, enter] of [
    ['Tab', 'Shift+Tab'],
    ['Shift+Tab', 'Tab'],
  ]) {
    await select(page, 'one\n\ntwo **th|ree**');
    await page.keyboard.press(leave);
    await expect(body(page)).not.toBeFocused();
    await page.keyboard.press(enter);
    await expect(body(page)).toBeFocused();
    expect(await marked(page)).toBe('one\n\ntwo **th|ree**');
  }
  await page.keyboard.type('x');
  expect(await source(page)).toBe('one\n\ntwo **thxree**');
});

for (const [draft, result, tag] of [
  ['a **bold**| b', 'a **bold*| b', 'strong'],
  ['a **|bold** b', 'a *|bold** b', 'strong'],
  ['a *it*| b', 'a *it| b', 'em'],
  ['a ~~gone~~| b', 'a ~~gone~| b', 's, del'],
  ['a `code`| b', 'a `code| b', 'code'],
  ['a [label](https://a.test)| b', 'a [label](https://a.test| b', '.md-link'],
  ['##| Title', '#| Title', 'h2'],
]) {
  test(`T7.9 Backspace over the revealed marker in ${JSON.stringify(draft)}`, async ({ page }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    const formatted = body(page).locator(tag);
    await expect(formatted).toHaveCount(1);
    await page.keyboard.press('Backspace');
    expect(await marked(page)).toBe(result);
    await expect(formatted).toHaveCount(0);
    await expectFaithful(page);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(draft);
    await expect(formatted).toHaveCount(1);
  });
}
