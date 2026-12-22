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

test('Shift+Enter stays in the item', async ({ page }) => {
  await start(page, '- one|');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('two');
  expect(await source(page)).toBe('- one\n  two');
  await expect(body(page).locator('li')).toHaveCount(1);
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
  expect(await marked(page)).toBe(reply.replace('|', '\n>\n> |'));
  await page.keyboard.type('mine');
  await expect(quotes(page)).toHaveCount(2);
  await expect(quotes(page).last()).not.toContainText('mine');
  await expect(quotes(page).first()).toContainText('mine');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('answer');
  expect(await marked(page)).toBe(reply.replace('|\n', '\n>\n> mine\n\nanswer|\n'));
  await expect(body(page).locator('p', { hasText: 'answer' })).toHaveCount(1);
  await expect(body(page).locator('blockquote', { hasText: 'answer' })).toHaveCount(0);
  await expectFaithful(page);
});

test('Enter in front of quoted text moves it down, then out of one quote at a time', async ({
  page,
}) => {
  await start(page, '> > one\n> > |two');
  for (const expected of [
    '> > one\n> > \n> > |two',
    '> > one\n> > \n> |two',
    '> > one\n> > \n|two',
    '> > one\n> > \n\n|two',
  ]) {
    await page.keyboard.press('Enter');
    expect(await marked(page)).toBe(expected);
    const depth = expected.match(/^.*\|/m)![0].split('>').length - 1;
    await expect(quotes(page).filter({ hasText: 'two' })).toHaveCount(depth);
  }
  await expectFaithful(page);
});

test('Shift+Enter keeps blank lines and new paragraphs in the quote', async ({ page }) => {
  await start(page, reply);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('new');
  expect(await marked(page)).toBe(reply.replace('|', '\n> > \n> > new|'));
  await expect(quotes(page)).toHaveCount(2);
  await expect(quotes(page).last().locator('p')).toHaveCount(2);
  await expectFaithful(page);
});

test('Backspace at the start of quoted text takes it out of one quote at a time', async ({
  page,
}) => {
  await start(page, '> > one\n> > |two');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('> > one\n>\n> |two');
  await expect(quotes(page).last()).not.toContainText('two');
  await expect(quotes(page).first()).toContainText('two');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('> > one\n>\n|two');
  await expect(quotes(page).filter({ hasText: 'two' })).toHaveCount(0);
  await expectFaithful(page);
  // Characters deleted without a pause are undone together.
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('> > one\n> > |two');
  await page.keyboard.press(`${mod}+Shift+z`);
  expect(await marked(page)).toBe('> > one\n>\n|two');
});

for (const [draft, ...keys] of [
  [reply, 'Enter'],
  [reply, 'Enter', 'Enter', 'Enter', 'Enter'],
  [reply, 'Shift+Enter', 'Shift+Enter', 'Enter'],
  ['> > one\n> > |two', 'Enter', 'Enter', 'Enter', 'Enter'],
  ['> one| two', 'Enter'],
  ['> one\ntw|o', 'Enter'],
  ['> one\n|two', 'Enter'],
  ['> ```\n> a|b\n> ```', 'Enter', 'Enter'],
  ['- > a|', 'Enter', 'Enter'],
])
  test(`Backspace takes back ${keys.join(', ')} in ${JSON.stringify(draft)}`, async ({ page }) => {
    await start(page, draft);
    const states: string[] = [];
    for (const key of keys) {
      states.push(await marked(page));
      await page.keyboard.press(key);
    }
    const last = await marked(page);
    while (states.length) {
      await page.keyboard.press('Backspace');
      expect(await marked(page)).toBe(states.pop());
    }
    await expectFaithful(page);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(last);
    await page.keyboard.press(`${mod}+Shift+z`);
    expect(await marked(page)).toBe(draft);
  });

test('Backspace removes an empty quoted line once something else happened after Enter', async ({
  page,
}) => {
  await start(page, '> one|');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('> one|');
});

test('Backspace joins text to the quote it left instead of moving it back in', async ({ page }) => {
  await start(page, '> > one|\n> > two');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
  expect(await marked(page)).toBe('> > one\n>\n|\n> > two');
  await select(page, '> > one\n>\n\n> > |two');
  for (const expected of [
    '> > one\n>\n\n> |two',
    '> > one\n>\n\n|two',
    '> > one\n>\n|two',
    '> > one|two',
  ]) {
    await page.keyboard.press('Backspace');
    expect(await marked(page)).toBe(expected);
  }
  await expectFaithful(page);
});

for (const [draft, result] of [
  ['> one\n|\ntwo', '> one|\n\ntwo'],
  ['> > one\n> |\n> two', '> > one|\n> \n> two'],
])
  test(`Backspace only moves the cursor in ${JSON.stringify(draft)}`, async ({ page }) => {
    await start(page, draft);
    await page.keyboard.press('Backspace');
    expect(await marked(page)).toBe(result);
    expect(await changes(page)).toBe(0);
    await page.keyboard.type('x');
    expect(await marked(page)).toBe(result.replace('|', 'x|'));
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(result);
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
