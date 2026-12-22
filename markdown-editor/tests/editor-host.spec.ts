import { expect, test, type Page } from '@playwright/test';
import type { Editor } from '../editor.ts';
import {
  body,
  expectFaithful,
  marked,
  mod,
  mountEditor,
  select,
  shown,
  source,
} from './editor-helpers.ts';

const changes = (page: Page) => page.evaluate(() => window.changes);

/** Leaves text half-composed, as an input method does until the writer accepts it. */
async function compose(page: Page, text: string) {
  const client = await page.context().newCDPSession(page);
  const end = text.length;
  await client.send('Input.imeSetComposition', { text, selectionStart: end, selectionEnd: end });
}

test('read-only hides the syntax and ignores input until it is turned off', async ({ page }) => {
  await mountEditor(page, 'a **bold** b');
  await select(page, 'a **bo|ld** b');
  await page.keyboard.type('x');
  expect(await shown(page)).toBe('a **boxld** b');

  await page.evaluate(() => window.editor.setReadOnly(true));
  expect(await shown(page)).toBe('a boxld b');
  await body(page).getByText('boxld').click();
  await page.evaluate(() => navigator.clipboard.writeText('pasted'));
  for (const key of ['y', 'Enter', 'Backspace', 'Delete', `${mod}+z`, `${mod}+v`, `${mod}+b`])
    await page.keyboard.press(key);
  expect(await source(page)).toBe('a **boxld** b');
  expect(await shown(page)).toBe('a boxld b');
  expect(await changes(page)).toEqual(['a **boxld** b']);

  await page.evaluate(() => window.editor.setReadOnly(false));
  await select(page, 'a **box|ld** b');
  expect(await shown(page)).toBe('a **boxld** b');
  await page.keyboard.type('y');
  expect(await marked(page)).toBe('a **boxy|ld** b');
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('a **bo|ld** b');
  await expectFaithful(page);
});

test('an editor that starts read-only can be edited once that is turned off', async ({ page }) => {
  await mountEditor(page, 'a **bold** b', { readOnly: true });
  await page.evaluate(() => window.editor.setReadOnly(false));
  await select(page, 'a **bo|ld** b');
  await page.keyboard.type('x');
  expect(await changes(page)).toEqual(['a **boxld** b']);
  expect(await shown(page)).toBe('a **boxld** b');
});

test('destroying an editor while composing drops the text and leaves nothing behind', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', ({ message }) => errors.push(message));
  await mountEditor(page, 'one two');
  await select(page, 'one| two');
  await compose(page, 'にほ');
  await page.evaluate(() => {
    window.editor.destroy();
    window.editor.destroy();
  });
  await expect(page.locator('#host')).toBeEmpty();
  await page.keyboard.type('x');
  await page.getByRole('button', { name: 'After' }).focus();
  await page.mouse.click(300, 300);
  expect(await changes(page)).toEqual([]);

  await page.evaluate(() => {
    window.editor = window.harness.mount(document.querySelector<HTMLElement>('#host')!, {
      source: 'again',
      label: 'Message body',
      spellcheck: false,
      readOnly: false,
      onChange: ({ source }) => window.changes.push(source),
      onFiles: () => undefined,
    });
    window.editor.focusEnd();
  });
  await page.keyboard.type('x');
  expect(await changes(page)).toEqual(['againx']);
  await expectFaithful(page);
  expect(errors).toEqual([]);
});

type Name = 'first' | 'second';
interface Pair {
  editors: Record<Name, Editor>;
  log: [Name, string][];
  add(name: Name, source: string): void;
}

/** Mounts two editors that log their changes together. */
async function mountTwo(page: Page, first: string, second: string) {
  await page.goto('/harness.html');
  await page.evaluate(
    ([first, second]) => {
      const pair = { editors: {}, log: [] } as unknown as Pair;
      pair.add = (name, source) => {
        const host = document.querySelector(`#${name}`) ?? document.createElement('div');
        host.id = name;
        document.querySelector('#host')!.append(host);
        pair.editors[name] = window.harness.mount(host as HTMLElement, {
          source,
          label: name,
          spellcheck: false,
          readOnly: false,
          onChange: (changed) => pair.log.push([name, changed.source]),
          onFiles: () => undefined,
        });
      };
      Object.assign(window, { pair });
      pair.add('first', first);
      pair.add('second', second);
    },
    [first, second]
  );
}

const inPair = <T>(page: Page, use: (pair: Pair) => T) =>
  page.evaluate(`(${use})(window.pair)`) as Promise<T>;
const sources = (page: Page) =>
  inPair(page, ({ editors }) => [
    editors.first.getDocument().source,
    editors.second.getDocument().source,
  ]);
const box = (page: Page, name: Name) => page.getByRole('textbox', { name });
const seen = (page: Page, name: Name) =>
  box(page, name).evaluate((root) => (root as HTMLElement).innerText);

test('two editors keep their text, syntax and history apart', async ({ page }) => {
  await mountTwo(page, 'one **two**', 'three **four**');
  await inPair(page, ({ editors }) => editors.first.focusEnd());
  await page.keyboard.type('A');
  expect(await seen(page, 'second')).toBe('three four');
  await inPair(page, ({ editors }) => editors.second.focusEnd());
  await expect(box(page, 'second')).toBeFocused();
  expect(await seen(page, 'first')).toBe('one twoA');
  expect(await seen(page, 'second')).toBe('three **four**');
  await page.keyboard.type('B');
  expect(await sources(page)).toEqual(['one **two**A', 'three **four**B']);

  // The last edit was in the second editor, but each one undoes its own.
  await inPair(page, ({ editors }) => editors.first.focus());
  await page.keyboard.press(`${mod}+z`);
  expect(await sources(page)).toEqual(['one **two**', 'three **four**B']);
  await page.keyboard.press(`${mod}+z`);
  expect(await sources(page)).toEqual(['one **two**', 'three **four**B']);
  expect(await inPair(page, ({ log }) => log)).toEqual([
    ['first', 'one **two**A'],
    ['second', 'three **four**B'],
    ['first', 'one **two**'],
  ]);
});

test('replacing or destroying one of two editors leaves the other as it was', async ({ page }) => {
  await mountTwo(page, 'one', 'two');
  await inPair(page, ({ editors }) => editors.first.focusEnd());
  await page.keyboard.type('A');
  await inPair(page, ({ editors }) => editors.second.focusEnd());
  await page.keyboard.type('B');

  // The host echoes one change and replaces the other draft while the writer is in the second.
  await inPair(page, ({ editors }) => {
    editors.second.replaceDocument('twoB');
    editors.first.replaceDocument('newer');
  });
  await expect(box(page, 'second')).toBeFocused();
  await page.keyboard.type('C');
  expect(await sources(page)).toEqual(['newer', 'twoBC']);
  await page.keyboard.press(`${mod}+z`);
  expect(await sources(page)).toEqual(['newer', 'two']);
  await inPair(page, ({ editors }) => editors.first.focus());
  await page.keyboard.press(`${mod}+z`);
  expect(await sources(page)).toEqual(['newer', 'two']);

  await inPair(page, ({ editors }) => {
    editors.second.focusEnd();
    editors.first.destroy();
  });
  await expect(box(page, 'first')).toHaveCount(0);
  await expect(box(page, 'second')).toBeFocused();
  await page.keyboard.type('D');
  await inPair(page, (pair) => {
    pair.log.length = 0;
    pair.add('first', 'again');
    pair.editors.first.focusEnd();
  });
  await page.keyboard.type('E');
  expect(await sources(page)).toEqual(['againE', 'twoD']);
  expect(await inPair(page, ({ log }) => log)).toEqual([['first', 'againE']]);
});
