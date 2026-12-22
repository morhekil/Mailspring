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

/** Mounts a source with `|` at the cursor and `^` at the other end of a selection. */
async function start(page: Page, text: string) {
  await mountEditor(page, text.replace(/[|^]/g, ''));
  await select(page, text);
}

const changes = (page: Page) => page.evaluate(() => window.changes.length);

test('T7.5 Enter continues a bullet list and ends it on an empty item', async ({ page }) => {
  await start(page, '- item|');
  await page.keyboard.press('Enter');
  expect(await marked(page)).toBe('- item\n- |');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('after');
  expect(await source(page)).toBe('- item\n- two\n\nafter');
  await expect(body(page).locator('li')).toHaveCount(2);
  await expect(body(page).locator('li', { hasText: 'after' })).toHaveCount(0);
  await expectFaithful(page);
});

test('T7.5 Enter counts ordered items up and ends their list too', async ({ page }) => {
  await start(page, '1. one|');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  expect(await marked(page)).toBe('1. one\n2. two\n3. |');
  await page.keyboard.press('Enter');
  expect(await marked(page)).toBe('1. one\n2. two\n\n|');
});

for (const [draft, result] of [
  ['- one|two', '- one\n|two'],
  ['> - one|two', '> - one\n|two'],
  ['- > one|two', '- > one\n|two'],
])
  test(`Shift+Enter only breaks the line in ${JSON.stringify(draft)}`, async ({ page }) => {
    await start(page, draft);
    await page.keyboard.press('Shift+Enter');
    expect(await marked(page)).toBe(result);
    await expectFaithful(page);
    await page.keyboard.press('Backspace');
    expect(await marked(page)).toBe(draft);
  });

for (const [draft, typed, result] of [
  ['- one|', '  two', '- one\n  two'],
  ['1. one|', '   two', '1. one\n   two'],
  ['> - one|', '>   two', '> - one\n>   two'],
])
  test(`${JSON.stringify(typed)} after Shift+Enter in ${JSON.stringify(draft)} stays in the item`, async ({
    page,
  }) => {
    await start(page, draft);
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type(typed);
    expect(await source(page)).toBe(result);
    await expect(body(page).locator('li')).toContainText('two');
  });

for (const key of ['Enter', 'Shift+Enter'])
  test(`${key} twice in open code in an item keeps what is typed in the code`, async ({ page }) => {
    await start(page, '|');
    await page.keyboard.type('- ```');
    await page.keyboard.press(key);
    await page.keyboard.type('one');
    await page.keyboard.press(key);
    await page.keyboard.press(key);
    await page.keyboard.type('two');
    expect(await source(page)).toBe('- ```\n  one\n  \n  two');
    await expect(body(page).locator('li pre')).toContainText('two');
    await expectFaithful(page);
  });

const reply = '> Worried.\n>\n> > Last year.|\n>\n> Can we start?\n\nafter';
const quotes = (page: Page) => body(page).locator('blockquote');

test('Enter continues a nested quote without splitting the quote around it', async ({ page }) => {
  await start(page, reply);
  await page.keyboard.press('Enter');
  await page.keyboard.type('new');
  expect(await marked(page)).toBe(reply.replace('|', '\n> > new|'));
  await expect(quotes(page)).toHaveCount(2);
  await expect(quotes(page).last()).toHaveText(/Last year\.\s*>\s*> new/);
  await expectFaithful(page);
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe(reply);
  await page.keyboard.press(`${mod}+Shift+z`);
  expect(await marked(page)).toBe(reply.replace('|', '\n> > |'));
});

test('Enter on an empty quoted line leaves one quote at a time', async ({ page }) => {
  await start(page, reply);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  expect(await marked(page)).toBe(reply.replace('|', '\n> |'));
  await page.keyboard.type('mine');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('answer');
  expect(await marked(page)).toBe(reply.replace('|\n', '\n> mine\n\nanswer|\n'));
  await expect(body(page).locator('p', { hasText: 'answer' })).toHaveCount(1);
  await expect(body(page).locator('blockquote', { hasText: 'answer' })).toHaveCount(0);
  await expectFaithful(page);
});

test('Enter in front of quoted text only moves it down', async ({ page }) => {
  await start(page, '> > one\n> > |two');
  for (const expected of ['> > one\n> > \n> > |two', '> > one\n> > \n> > \n> > |two']) {
    await page.keyboard.press('Enter');
    expect(await marked(page)).toBe(expected);
    await expect(quotes(page).filter({ hasText: 'two' })).toHaveCount(2);
  }
  await expectFaithful(page);
});

test('Shift+Enter starts a line without markers', async ({ page }) => {
  await start(page, '> > one|two');
  await page.keyboard.press('Shift+Enter');
  expect(await marked(page)).toBe('> > one\n|two');
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('> > one|two');
});

test('Backspace takes a line that is deeper than the one above out of one quote at a time', async ({
  page,
}) => {
  await start(page, 'one\n\n> > |two');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('one\n\n> |two');
  await expect(quotes(page)).toHaveCount(1);
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('one\n\n|two');
  await expect(quotes(page)).toHaveCount(0);
  await expectFaithful(page);
});

for (const [draft, keys, result] of [
  ['> > one|', ['Enter', 'Backspace'], '> > one|'],
  ['> > one|', ['Enter', 'Enter', 'Backspace'], '> > one|'],
  ['> > one|', ['Enter', 'Enter', 'Enter', 'Backspace'], '> > one\n|'],
  ['> one|two', ['Enter', 'Backspace'], '> one|two'],
  ['> one|two', ['Shift+Enter', 'Backspace'], '> one|two'],
  ['one|two', ['Enter', 'Enter', 'Backspace', 'Backspace'], 'one|two'],
  ['> ```\n> a|b\n> ```', ['Enter', 'Backspace'], '> ```\n> a|b\n> ```'],
] as const)
  test(`${keys.join(', ')} in ${JSON.stringify(draft)}`, async ({ page }) => {
    await start(page, draft);
    for (const key of keys) await page.keyboard.press(key);
    expect(await marked(page)).toBe(result);
    await expectFaithful(page);
  });

test('Backspace takes text out of its quotes and then joins it to the one above', async ({
  page,
}) => {
  await start(page, '> > one|\n> > two');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
  expect(await marked(page)).toBe('> > one\n\n|\n> > two');
  await select(page, '> > one\n\n\n> > |two');
  for (const expected of [
    '> > one\n\n\n> |two',
    '> > one\n\n\n|two',
    '> > one\n\n|two',
    '> > one\n|two',
    '> > one|two',
  ]) {
    await page.keyboard.press('Backspace');
    expect(await marked(page)).toBe(expected);
  }
  await expectFaithful(page);
  // The two empty lines come back together, like other characters deleted without a pause.
  for (const expected of [
    '> > one\n|two',
    '> > one\n\n\n|two',
    '> > one\n\n\n> |two',
    '> > one\n\n\n> > |two',
  ]) {
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(expected);
  }
});

test('Backspace removes a blank quoted line that Up reached', async ({ page }) => {
  await start(page, '> > one\n> > \n> > |two');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('> > one|\n> > two');
  await expectFaithful(page);
});

test('Backspace after Enter over a selection does not bring the selected text back', async ({
  page,
}) => {
  await start(page, '> one ^two| three');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('> one | three');
});

test('Backspace after Enter in a list still removes the new marker', async ({ page }) => {
  await start(page, '> - one|');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('> - one\n> |');
});

for (const [draft, typed, result] of [
  ['one\n|', '> two', 'one\n> two|'],
  ['one\n|', '>two', 'one\n> two|'],
  ['one\n|two\nthree', '>>', 'one\n> > |two\nthree'],
  ['one\n|', '> > two', 'one\n> > two|'],
  ['one\n|', '>  two', 'one\n>  two|'],
  ['one |two', '> ', 'one > |two'],
])
  test(`typing ${JSON.stringify(typed)} in ${JSON.stringify(draft)}`, async ({ page }) => {
    await start(page, draft);
    await page.keyboard.type(typed);
    expect(await marked(page)).toBe(result);
    await expectFaithful(page);
  });

test('a space is kept once the cursor has moved after a quote mark', async ({ page }) => {
  await start(page, 'one\n|two');
  await page.keyboard.type('>');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type(' ');
  expect(await source(page)).toBe('one\n>  two');
});

const isMac = process.platform === 'darwin';
for (const key of isMac ? ['Alt+Backspace', 'Meta+Backspace'] : ['Control+Backspace'])
  for (const [draft, result] of [
    ['- one\n- |two', '- one\n|two'],
    ['> |quote', '|quote'],
  ])
    test(`${key} removes the marker in ${JSON.stringify(draft)}`, async ({ page }) => {
      await start(page, draft);
      await page.keyboard.press(key);
      expect(await marked(page)).toBe(result);
      await expectFaithful(page);
      await page.keyboard.press(`${mod}+z`);
      expect(await marked(page)).toBe(draft);
    });

test('T7.6 the bracket keys indent and outdent an item, and undo in one step', async ({ page }) => {
  await start(page, '- one\n- two|');
  await page.keyboard.press(`${mod}+]`);
  expect(await marked(page)).toBe('- one\n  - two|');
  await expect(body(page).locator('li li')).toHaveCount(1);
  await page.keyboard.press(`${mod}+[`);
  expect(await marked(page)).toBe('- one\n- two|');
  await page.keyboard.press(`${mod}+z`);
  expect(await source(page)).toBe('- one\n  - two');
  expect(page.url()).toContain('/harness.html');
});

for (const [key, marker, tag] of [
  ['b', '**', 'strong'],
  ['i', '*', 'em'],
]) {
  test(`T7.7 ${key} wraps the selection in ${marker} and unwraps it again`, async ({ page }) => {
    await start(page, 'a ^word| b');
    await page.keyboard.press(`${mod}+${key}`);
    expect(await marked(page)).toBe(`a ${marker}^word|${marker} b`);
    await expect(body(page).locator(tag)).toContainText('word');
    await page.keyboard.press(`${mod}+${key}`);
    expect(await marked(page)).toBe('a ^word| b');
    await expect(body(page).locator(tag)).toHaveCount(0);
    expect(await changes(page)).toBe(2);
    await page.keyboard.press(`${mod}+z`);
    expect(await source(page)).toBe(`a ${marker}word${marker} b`);
  });
}

test('T7.7 typing after the key on an empty selection gives bold text', async ({ page }) => {
  await start(page, 'a |');
  await page.keyboard.press(`${mod}+b`);
  await page.keyboard.type('bold');
  expect(await marked(page)).toBe('a **bold|**');
});

test('T7.8 K makes a link and puts the cursor where its address goes', async ({ page }) => {
  await start(page, 'see ^the plan|');
  await page.keyboard.press(`${mod}+k`);
  expect(await marked(page)).toBe('see [the plan](|)');
  await page.keyboard.type('https://example.com');
  expect(await source(page)).toBe('see [the plan](https://example.com)');
  await expect(body(page).locator('.md-link')).toHaveCount(1);
});

test('the keys do nothing while the editor is read-only', async ({ page }) => {
  await start(page, '- one\n- ^two|');
  await page.evaluate(() => window.editor.setReadOnly(true));
  for (const key of [`${mod}+b`, `${mod}+i`, `${mod}+k`, `${mod}+]`, 'Enter'])
    await page.keyboard.press(key);
  expect(await source(page)).toBe('- one\n- two');
  expect(await changes(page)).toBe(0);
});

test('a reversed selection keeps its direction', async ({ page }) => {
  await start(page, 'a |word^ b');
  await page.keyboard.press(`${mod}+b`);
  expect(await marked(page)).toBe('a **|word^** b');
});
