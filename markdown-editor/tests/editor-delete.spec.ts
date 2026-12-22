import { expect, test } from '@playwright/test';
import {
  body,
  expectFaithful,
  marked,
  mod,
  mountEditor,
  select,
  selectRange,
  source,
} from './editor-helpers.ts';

const word = process.platform === 'darwin' ? 'Alt' : 'Control';

for (const [key, draft, result] of [
  // The line above ends in syntax that is hidden.
  ['Backspace', 'See [plan](https://a.test)\n|\nNext', 'See [plan](https://a.test)|\nNext'],
  ['Backspace', '**bold**\n|\nNext', '**bold**|\nNext'],
  ['Backspace', '- `x`\n|\nNext', '- `x`|\nNext'],
  ['Backspace', '### T ###\n|\nNext', '### T ###|\nNext'],
  ['Backspace', 'T\n---\n|after', 'T\n---|after'],
  ['Backspace', '```\nx\n```\n|\nNext', '```\nx\n```|\nNext'],
  ['Backspace', '**bold**\r\n|\r\nNext', '**bold**|\r\nNext'],
  // The line below starts with it.
  ['Delete', 'a|\n**bold**', 'a|**bold**'],
  ['Delete', 'a\n|\n[label](https://a.test)', 'a\n|[label](https://a.test)'],
  ['Delete', 'a\n|\n```\nx\n```', 'a\n|```\nx\n```'],

  // A word or line that is longer than the text next to the cursor.
  [`${word}+Backspace`, 'a **bold** |next', 'a |next'],
  [`${word}+Backspace`, 'a [label](https://a.test) |next', 'a |next'],
  [`${word}+Backspace`, 'a **two words** |next', 'a **two words**|next'],
  [`${word}+Backspace`, 'a **one *two*** |next', 'a **one *two***|next'],
  [`${word}+Backspace`, 'a\n\n|next', 'a\n|next'],
  [`${word}+Delete`, 'a| **bold** next', 'a| next'],
  [`${word}+Delete`, 'a| **two words** next', 'a|**two words** next'],
  [`${word}+Delete`, 'a|\n\nnext', 'a|\nnext'],
]) {
  test(`${key} in ${JSON.stringify(draft)}`, async ({ page }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    expect(await marked(page)).toBe(draft);
    await page.keyboard.press(key);
    expect(await marked(page)).toBe(result);
    await expectFaithful(page);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(draft);
  });
}

const table = '| a | b |\n| - | - |\n| c | **d** |';

for (const [key, before, after, result] of [
  ['Backspace', `${table}\n`, '\nnext', `${table}|\nnext`],
  ['Backspace', `${table}\n`, '', `${table}|`],
  ['Delete', 'x\n', `\n${table}`, `x\n|${table}`],
  ['Delete', table, '\n\nnext', `${table}|\nnext`],
  ['Delete', table, '\nnext', `${table}|next`],
]) {
  const draft = `${before}|${after}`;
  test(`${key} beside a table in ${JSON.stringify(draft)}`, async ({ page }) => {
    await mountEditor(page, before + after);
    await selectRange(page, before.length);
    expect(await marked(page)).toBe(draft);
    await page.keyboard.press(key);
    expect(await marked(page)).toBe(result);
    await expectFaithful(page);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(draft);
  });
}

for (const [name, text, stays] of [
  ['an emoji family', 'x👩‍👩‍👧‍👦', 'x'],
  ['a flag', 'x🇦🇺', 'x'],
  ['the last sign of a Hindi syllable', 'क्षि', 'क्ष'],
]) {
  test(`Backspace deletes ${name}`, async ({ page }) => {
    await mountEditor(page, text);
    await selectRange(page, text.length);
    await page.keyboard.press('Backspace');
    expect(await source(page)).toBe(stays);
  });
}

test('holding Backspace empties a draft with every kind of block', async ({ page }) => {
  await mountEditor(
    page,
    `# T **b**\n\ntext [l](https://a.test)\n\n- one\n  - \`x\`\n\n> q\n\n${table}\n\n---\n\n\`\`\`\nx\n\`\`\`\n`
  );
  await body(page).focus();
  await page.evaluate(() => window.editor.focusEnd());
  const { length } = await source(page);
  for (let i = 0; i < length && (await source(page)); i++) await page.keyboard.press('Backspace');
  expect(await source(page)).toBe('');
  await expectFaithful(page);
});
