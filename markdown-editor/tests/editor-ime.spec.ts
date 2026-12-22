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

/** Composes text the way an input method does. */
async function inputMethod(page: Page) {
  const client = await page.context().newCDPSession(page);
  return {
    async compose(...steps: string[]) {
      for (const text of steps)
        await client.send('Input.imeSetComposition', {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        });
    },
    commit: (text: string) => client.send('Input.insertText', { text }),
    cancel: () =>
      client.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 }),
  };
}

const changes = (page: Page) => page.evaluate(() => window.changes);

/** The elements and classes of the editor, without its text. */
const structure = (page: Page) =>
  body(page).evaluate((root) =>
    [root, ...root.querySelectorAll('*')].map((el) => [
      el.tagName,
      el.className,
      el.childNodes.length,
      Math.round(el.getBoundingClientRect().top),
    ])
  );

test('T7.11 composing inside bold text commits it once, at the cursor', async ({ page }) => {
  await mountEditor(page, 'a **bold** b');
  await select(page, 'a **bo|ld** b');
  const ime = await inputMethod(page);
  await ime.compose('n', 'に', 'にほ', 'にほん');
  expect(await body(page).locator('strong').innerText()).toBe('**boにほんld**');
  expect(await changes(page)).toEqual([]);
  await ime.commit('日本');
  expect(await marked(page)).toBe('a **bo日本|ld** b');
  expect(await changes(page)).toEqual(['a **bo日本ld** b']);
  await page.keyboard.type('x');
  await expect(body(page).locator('strong')).toHaveText('**bo日本xld**');
  await expectFaithful(page);
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('a **bo|ld** b');
});

for (const draft of [
  '|',
  'a|',
  'a\n|\nb',
  'a\n\n\n|\n\n\nb',
  '|**bold**',
  '**|bold**',
  '**bold|**',
  '**bold**|',
  '[label|](https://example.com)',
  '- |',
  '- one|\n- two',
  '> |quote\n> on',
  '# |Title',
  '```\ncode|',
  '```\ncode\n|',
  '---|',
  'a  \n|',
]) {
  test(`composing at ${JSON.stringify(draft)}`, async ({ page }) => {
    const text = draft.replace('|', '');
    const at = draft.indexOf('|');
    const ime = await inputMethod(page);
    await mountEditor(page, text);
    await select(page, draft);
    const before = await structure(page);

    await ime.compose('に', 'にほ');
    await ime.cancel();
    expect(await marked(page)).toBe(draft);
    expect(await changes(page)).toEqual([]);
    expect(await structure(page)).toEqual(before);

    await ime.compose('に', 'にほ');
    await ime.commit('日本');
    expect(await marked(page)).toBe(`${text.slice(0, at)}日本|${text.slice(at)}`);
    await expectFaithful(page);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(draft);
    expect(await structure(page)).toEqual(before);
  });
}

test('composing in a table cell', async ({ page }) => {
  await mountEditor(page, '| a | b |\n| - | - |\n| c | d |');
  await body(page).getByText('d', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  const ime = await inputMethod(page);
  await ime.compose('に');
  await ime.commit('日本');
  expect(await source(page)).toBe('| a | b |\n| - | - |\n| c | d日本 |');
  await expectFaithful(page);
});

for (const [draft, composed] of [
  ['a **^bold|** b', 'a **日|** b'],
  ['one ^two\n\n- three\n- fo|ur\n\nfive', 'one 日|ur\n\nfive'],
]) {
  test(`composing over ${JSON.stringify(draft)}`, async ({ page }) => {
    await mountEditor(page, draft.replace(/[\^|]/g, ''));
    await select(page, draft);
    const ime = await inputMethod(page);

    await ime.compose('に');
    await ime.cancel();
    expect(await marked(page)).toBe(draft);
    expect(await changes(page)).toEqual([]);

    await ime.compose('に');
    await ime.commit('日');
    expect(await marked(page)).toBe(composed);
    expect(await changes(page)).toHaveLength(1);
    await expectFaithful(page);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe(draft);
  });
}

test('the whole draft stays selected after a cancelled composition and after undo', async ({
  page,
}) => {
  const draft = '# a\n\n```\nb\n```\n\n| c |\n| - |\n\n> d';
  await mountEditor(page, draft);
  await body(page).focus();
  await page.keyboard.press(`${mod}+a`);
  const ime = await inputMethod(page);
  await ime.compose('に');
  await ime.cancel();
  expect(await source(page)).toBe(draft);
  await expectFaithful(page);
  await ime.compose('に');
  await ime.commit('日');
  expect(await source(page)).toBe('日');
  await page.keyboard.press(`${mod}+z`);
  expect(await source(page)).toBe(draft);
  await page.keyboard.type('x');
  expect(await source(page)).toBe('x');
});

test('shortcuts pressed while composing do not reach the host or the text', async ({ page }) => {
  await mountEditor(page, 'a **bold** b');
  await select(page, 'a **bold|** b');
  await page.evaluate(() => {
    Object.assign(window, { keys: [] });
    window.addEventListener('keydown', (event) => (window as any).keys.push(event.key));
  });
  const ime = await inputMethod(page);
  await ime.compose('に');
  await body(page).evaluate((root) => {
    for (const key of ['Enter', 'b', 'z'])
      root.dispatchEvent(
        new KeyboardEvent('keydown', { key, metaKey: true, isComposing: true, bubbles: true })
      );
  });
  expect(await page.evaluate(() => (window as any).keys)).toEqual([]);
  await ime.commit('日');
  expect(await source(page)).toBe('a **bold日** b');
});

test('a spelling correction is one edit that can be undone', async ({ page }) => {
  await mountEditor(page, 'a **teh** cat');
  await select(page, 'a **t|eh** cat');
  await body(page).evaluate((root) => {
    const word = [...root.querySelector('strong')!.childNodes].find(
      (node) => node instanceof Text
    )!;
    const range = { startContainer: word, startOffset: 0, endContainer: word, endOffset: 3 };
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', 'the');
    root.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertReplacementText',
        dataTransfer,
        targetRanges: [new StaticRange(range)],
        cancelable: true,
        bubbles: true,
      })
    );
  });
  expect(await marked(page)).toBe('a **the|** cat');
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('a **t|eh** cat');
  await page.keyboard.type('x');
  expect(await marked(page)).toBe('a **tx|eh** cat');
  await expectFaithful(page);
});

/**
 * Replaces the selection the way an app or a browser feature does when `beforeinput` cannot stop it.
 * Chromium sends no `beforeinput` for a script's edit, so `isAnnounced` adds one.
 */
const replaceNatively = (page: Page, text: string, isAnnounced: boolean) =>
  body(page).evaluate(
    (root, { text, isAnnounced }) => {
      const inputType = 'insertReplacementText';
      if (isAnnounced)
        root.dispatchEvent(new InputEvent('beforeinput', { inputType, data: text, bubbles: true }));
      document.execCommand('insertText', false, text);
    },
    { text, isAnnounced }
  );

for (const isAnnounced of [true, false])
  for (const [draft, text, replaced] of [
    ['a **^teh|** cat', 'the', 'a **the|** cat'],
    ['a **^b** c| d', 'x', 'a **x| d'],
    ['> ^alot|\n> on', 'a lot', '> a lot|\n> on'],
    ['> > - [ ] ^alot|', 'a lot', '> > - [ ] a lot|'],
    ['- one\n- ^alot|\n- two', 'a lot', '- one\n- a lot|\n- two'],
    ['1. ^alot|\n\nb', 'a lot', '1. a lot|\n\nb'],
    ['[^teh|](https://example.com)', 'the', '[the|](https://example.com)'],
    ['one ^two\n\n- three\n- fo|ur', 'x', 'one x|ur'],
  ] as const)
    test(`a native replacement ${isAnnounced ? 'after' : 'without'} beforeinput in ${JSON.stringify(draft)}`, async ({
      page,
    }) => {
      await mountEditor(page, draft.replace(/[\^|]/g, ''));
      await select(page, draft);
      const before = await structure(page);
      await replaceNatively(page, text, isAnnounced);
      expect(await marked(page)).toBe(replaced);
      expect(await changes(page)).toEqual([replaced.replace('|', '')]);
      await expectFaithful(page);
      await page.keyboard.type('z');
      expect(await marked(page)).toBe(replaced.replace('|', 'z|'));
      await page.keyboard.press(`${mod}+z`);
      await page.keyboard.press(`${mod}+z`);
      expect(await marked(page)).toBe(draft);
      expect(await structure(page)).toEqual(before);
      await page.keyboard.press(`${mod}+Shift+z`);
      expect(await marked(page)).toBe(replaced);
      await expectFaithful(page);
    });

test('formatting that the browser adds leaves the draft and its history alone', async ({
  page,
}) => {
  await mountEditor(page, 'a b');
  await select(page, 'a |b');
  await page.keyboard.type('x');
  await select(page, 'a ^xb|');
  const before = await structure(page);
  await page.evaluate(() => document.execCommand('bold'));
  expect(await marked(page)).toBe('a ^xb|');
  expect(await changes(page)).toEqual(['a xb']);
  expect(await structure(page)).toEqual(before);
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('a |b');
});

test('a native deletion joins two quoted lines without leaving a marker', async ({ page }) => {
  await mountEditor(page, '> a\n> b');
  await select(page, '> a\n> |b');
  await page.evaluate(() => document.execCommand('delete'));
  expect(await marked(page)).toBe('> a|b');
  await expectFaithful(page);
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('> a\n> |b');
});

test('composing goes on after a native replacement', async ({ page }) => {
  await mountEditor(page, '> wat');
  await select(page, '> ^wat|');
  await replaceNatively(page, 'his', false);
  const ime = await inputMethod(page);
  await ime.compose('に', 'にほ');
  expect(await changes(page)).toEqual(['> his']);
  await ime.commit('日本');
  expect(await marked(page)).toBe('> his日本|');
  expect(await changes(page)).toEqual(['> his', '> his日本']);
  await expectFaithful(page);
});

/** Things that reach the editor from outside while text is being composed. */
const interruptions: Record<string, (page: Page) => Promise<unknown>> = {
  paste: (page) =>
    body(page).evaluate((root) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'x');
      root.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }));
    }),
  'paste a file': (page) =>
    body(page).evaluate((root) => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File([''], 'a.txt'));
      root.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }));
    }),
  drop: (page) =>
    body(page).evaluate((root) => {
      const end = document.createRange();
      end.selectNodeContents(root);
      const { right, top } = [...end.getClientRects()].at(-1)!;
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', 'x');
      root.dispatchEvent(
        new DragEvent('drop', { clientX: right, clientY: top + 5, dataTransfer, cancelable: true })
      );
    }),
  undo: (page) =>
    body(page).evaluate((root) =>
      root.dispatchEvent(
        new InputEvent('beforeinput', { inputType: 'historyUndo', cancelable: true })
      )
    ),
  focusEnd: (page) => page.evaluate(() => window.editor.focusEnd()),
};

for (const [name, reported, result] of [
  ['paste', ['a **boにld** b', 'a **boにxld** b'], 'a **boにx|ld** b'],
  ['paste a file', ['a **boにld** b'], 'a **boに|ld** b'],
  ['drop', ['a **boにld** b', 'a **boにld** bx'], 'a **boにld** bx|'],
  ['undo', ['a **boにld** b', 'a **bold** b'], 'a **bo|ld** b'],
  ['focusEnd', ['a **boにld** b'], 'a **boにld** b|'],
] as const) {
  test(`${name} while composing keeps the composed text once`, async ({ page }) => {
    await mountEditor(page, 'a **bold** b');
    await select(page, 'a **bo|ld** b');
    const ime = await inputMethod(page);
    await ime.compose('に');
    await interruptions[name](page);
    expect(await changes(page)).toEqual(reported);
    expect(await marked(page)).toBe(result);
    await expectFaithful(page);
    await page.keyboard.type('z');
    expect(await marked(page)).toBe(result.replace('|', 'z|'));
  });
}

test('replacing the draft while composing drops the composed text and reports nothing', async ({
  page,
}) => {
  await mountEditor(page, 'a **bold** b');
  await select(page, 'a **bo|ld** b');
  const ime = await inputMethod(page);
  await ime.compose('に');
  await page.evaluate(() => window.editor.replaceDocument('a **bold** b'));
  expect(await body(page).innerText(), 'the same text leaves the composition open').toContain('に');
  await page.evaluate(() => window.editor.replaceDocument('new **text**'));
  expect(await changes(page)).toEqual([]);
  await expectFaithful(page);
  await page.keyboard.type('z');
  expect(await marked(page)).toBe('new **z|text**');
});

test('locking the draft while composing keeps the composed text', async ({ page }) => {
  await mountEditor(page, 'a **bold** b');
  await select(page, 'a **bo|ld** b');
  const ime = await inputMethod(page);
  await ime.compose('に');
  await page.evaluate(() => window.editor.setReadOnly(false));
  expect(await changes(page), 'an editable draft is not disturbed').toEqual([]);
  await page.evaluate(() => window.editor.setReadOnly(true));
  expect(await changes(page)).toEqual(['a **boにld** b']);
  await expectFaithful(page);
});
