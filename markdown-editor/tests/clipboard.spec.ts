import { expect, test, type Page } from '@playwright/test';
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

const everything = [
  '# Plan **today**',
  '',
  '- see **bold**, [one](https://one.test) and [two](https://two.test "Second")',
  '- plain',
  '',
  '> quoted _words_',
  '',
  '```ts',
  "const tab = '\t';",
  '```',
  '',
  '',
  '',
  'Last line  ',
  '',
].join('\n');

const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

async function copy(page: Page): Promise<string> {
  await page.evaluate(() => navigator.clipboard.writeText('nothing was copied'));
  await page.keyboard.press(`${mod}+c`);
  return clipboard(page);
}

async function paste(page: Page, data: Record<string, string>) {
  await page.evaluate(
    (data) =>
      navigator.clipboard.write([
        new ClipboardItem(
          Object.fromEntries(
            Object.entries(data).map(([type, text]) => [type, new Blob([text], { type })])
          )
        ),
      ]),
    data
  );
  await page.keyboard.press(`${mod}+v`);
}

/** Hands over data that a page cannot put on the system clipboard, such as named files. */
async function hand(
  page: Page,
  type: 'paste' | 'drop',
  data: { files?: string[]; text?: string; html?: string }
) {
  await body(page).evaluate(
    (element, { type, files = [], text, html }) => {
      const transfer = new DataTransfer();
      for (const name of files)
        transfer.items.add(
          new File(['12345'], name, { type: name.endsWith('.png') ? 'image/png' : '' })
        );
      if (text !== undefined) transfer.setData('text/plain', text);
      if (html !== undefined) transfer.setData('text/html', html);
      const init = { bubbles: true, cancelable: true };
      const { x, y } = element.getBoundingClientRect();
      element.dispatchEvent(
        type === 'paste'
          ? new ClipboardEvent('paste', { ...init, clipboardData: transfer })
          : new DragEvent('drop', {
              ...init,
              dataTransfer: transfer,
              clientX: x + 1,
              clientY: y + 5,
            })
      );
    },
    { type, ...data }
  );
}

const files = (page: Page) => page.evaluate(() => window.files);
const changes = (page: Page) => page.evaluate(() => window.changes);

test('T5.1 copying everything gives the exact source', async ({ page }) => {
  await mountEditor(page, everything);
  await body(page).focus();
  await page.keyboard.press(`${mod}+a`);
  expect(await copy(page)).toBe(everything);
  expect(await changes(page)).toEqual([]);
});

test('T5.2 a triple click on a list item copies its line', async ({ page }) => {
  await mountEditor(page, everything);
  await page.getByText('see').click({ clickCount: 3, position: { x: 5, y: 5 } });
  const line = '- see **bold**, [one](https://one.test) and [two](https://two.test "Second")';
  expect((await copy(page)).replace(/\n$/, '')).toBe(line);
  // The bullet is drawn in place of the hyphen, which stays hidden.
  expect(await shown(page)).toContain(line.slice(2));
  expect(await shown(page)).not.toContain(line);
});

test('T5.3 the whole text of a bold element is copied with its markers', async ({ page }) => {
  await mountEditor(page, 'a **bold** b');
  await select(page, 'a **|bold** b');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
  expect(await marked(page)).toBe('a **^bold|** b');
  expect(await copy(page)).toBe('**bold**');
});

test('T5.4 one word of a bold element is copied alone', async ({ page }) => {
  await mountEditor(page, '**one middle three**');
  const at = await page.evaluate(() => {
    const text = document.querySelector('[role=textbox] strong')!;
    const texts = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const start = texts.currentNode.textContent!.indexOf('middle');
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(texts.currentNode, start);
      range.setEnd(texts.currentNode, start + 'middle'.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }
  });
  await page.mouse.dblclick(at!.x, at!.y);
  expect(await marked(page)).toBe('**one ^middle| three**');
  expect(await copy(page)).toBe('middle');
});

test('T5.5 the whole label of a link is copied with its destination', async ({ page }) => {
  await mountEditor(page, 'a [label](https://a.test) b');
  await select(page, 'a [^label|](https://a.test) b');
  expect(await copy(page)).toBe('[label](https://a.test)');
});

test('T5.6 cutting removes what it copies', async ({ page }) => {
  await mountEditor(page, 'a [label](https://a.test) b **one two**');
  await select(page, 'a [^label|](https://a.test) b **one two**');
  await page.keyboard.press(`${mod}+x`);
  expect(await clipboard(page)).toBe('[label](https://a.test)');
  expect(await marked(page)).toBe('a | b **one two**');
  await select(page, 'a  b **^one| two**');
  await page.keyboard.press(`${mod}+x`);
  expect(await clipboard(page)).toBe('one');
  expect(await source(page)).toBe('a  b ** two**');
  await expectFaithful(page);
});

test('copying and cutting without a selection leave the clipboard alone', async ({ page }) => {
  await mountEditor(page, '**bold**');
  await select(page, '**bold|**');
  expect(await copy(page)).toBe('nothing was copied');
  await page.keyboard.press(`${mod}+x`);
  expect(await clipboard(page)).toBe('nothing was copied');
  expect(await source(page)).toBe('**bold**');
});

test('T5.7 pasted Markdown is inserted as it is and styled', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).focus();
  await paste(page, { 'text/plain': everything });
  expect(await source(page)).toBe(everything);
  for (const element of ['h1', 'ul li', '.md-link', 'blockquote em', 'pre'])
    await expect(body(page).locator(element).first()).toBeVisible();
  await expectFaithful(page);
});

test('T5.8 a copied document pastes back unchanged', async ({ page }) => {
  await mountEditor(page, everything);
  await body(page).focus();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.press(`${mod}+c`);
  await mountEditor(page, '');
  await body(page).focus();
  await page.keyboard.press(`${mod}+v`);
  expect(await source(page)).toBe(everything);
});

test('T5.9 pasted line endings become line feeds', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).focus();
  await hand(page, 'paste', { text: 'one\r\ntwo\rthree\n\r\nfour\t \r\n' });
  expect(await source(page)).toBe('one\ntwo\nthree\n\nfour\t \n');
});

test('T5.10 plain text is pasted when the clipboard also has HTML', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).focus();
  await paste(page, {
    'text/html': '<h1>Rich</h1>',
    'text/plain': 'plain *text*',
  });
  expect(await source(page)).toBe('plain *text*');
  await expect(body(page).locator('h1')).toHaveCount(0);
});

test('T4.1 typing after a paste keeps every space and blank line', async ({ page }) => {
  const pasted = '\tindented\ttab\ntrailing  \n\n\n\nafter  three blank lines\n';
  await mountEditor(page, '');
  await body(page).focus();
  await paste(page, { 'text/plain': pasted });
  await page.keyboard.type('end  ');
  expect(await source(page)).toBe(`${pasted}end  `);
  await select(page, `${pasted.replace('trailing', 'trailing|')}end  `);
  await page.keyboard.type(' x');
  expect(await source(page)).toBe(`${pasted.replace('trailing', 'trailing x')}end  `);
  await expectFaithful(page);
});

for (const type of ['paste', 'drop'] as const) {
  test(`a file ${type} reaches the host once and inserts nothing`, async ({ page }) => {
    await mountEditor(page, 'draft');
    await body(page).focus();
    await hand(page, type, { files: ['a.txt', 'b.png'], text: 'a.txt\nb.png' });
    expect(await files(page)).toEqual([['a.txt', 'b.png']]);
    expect(await source(page)).toBe('draft');
    expect(await changes(page)).toEqual([]);
  });

  test(`a read-only editor ignores a ${type}`, async ({ page }) => {
    await mountEditor(page, 'draft', { readOnly: true });
    await hand(page, type, { files: ['a.txt'], text: 'a.txt' });
    await hand(page, type, { text: 'text' });
    expect(await files(page)).toEqual([]);
    expect(await source(page)).toBe('draft');
    await expectFaithful(page);
  });
}

test('a copied image reaches the host as a file', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).focus();
  await hand(page, 'paste', {
    files: ['image.png'],
    html: '<meta><img src="https://a.test/i.png">',
  });
  expect(await files(page)).toEqual([['image.png']]);
  expect(await source(page)).toBe('');
});

test('copied spreadsheet cells are pasted as text, not as their picture', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).focus();
  await hand(page, 'paste', {
    files: ['image.png'],
    html: '<style>td{color:red}</style><table><tr><td>1</td><td>2</td></tr></table>',
    text: '1\t2',
  });
  expect(await files(page)).toEqual([]);
  expect(await source(page)).toBe('1\t2');
});

test('a file that is not a picture of the pasted text reaches the host', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).focus();
  await hand(page, 'paste', { files: ['report.pdf'], html: '<p>note</p>', text: 'note' });
  await hand(page, 'paste', { files: ['image.png'], html: '<p>note</p>' });
  expect(await files(page)).toEqual([['report.pdf'], ['image.png']]);
  expect(await source(page)).toBe('');
});

test('T5.11 pasting replaces the selection and one undo restores it', async ({ page }) => {
  await mountEditor(page, 'one [label](https://a.test) three');
  await select(page, 'one [^label|](https://a.test) three');
  await paste(page, { 'text/plain': 'new\nlabel' });
  expect(await marked(page)).toBe('one [new\nlabel|](https://a.test) three');
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe('one [^label|](https://a.test) three');
});

test('a selection made backwards across a list and a link is copied and restored', async ({
  page,
}) => {
  const before = '- one\n- |two\n\nsee [label^](https://a.test)';
  await mountEditor(page, before.replace(/[\^|]/g, ''));
  await select(page, before);
  expect(await copy(page)).toBe('- two\n\nsee [label](https://a.test)');
  await page.keyboard.type('x');
  expect(await source(page)).toBe('- one\n- x](https://a.test)');
  await page.keyboard.press(`${mod}+z`);
  expect(await marked(page)).toBe(before);
});

test('copying an ordered list backwards keeps the written markers and selection', async ({
  page,
}) => {
  const before = '5. five\n5. |six\n\n   9) nested^';
  await mountEditor(page, before.replace(/[\^|]/g, ''));
  await select(page, before);
  expect(await copy(page)).toBe('5. six\n\n   9) nested');
  expect(await marked(page)).toBe(before);
});

for (const [name, edit, after] of [
  ['typing', (page: Page) => page.keyboard.type('x'), 'a [x](https://a.test)'],
  ['pasting', (page: Page) => paste(page, { 'text/plain': 'x' }), 'a [x](https://a.test)'],
  ['deleting', (page: Page) => page.keyboard.press('Delete'), 'a [](https://a.test)'],
] as const) {
  test(`${name} over a whole label keeps its destination`, async ({ page }) => {
    await mountEditor(page, 'a [label](https://a.test)');
    await select(page, 'a [^label|](https://a.test)');
    await edit(page);
    expect(await source(page)).toBe(after);
    await page.keyboard.press(`${mod}+z`);
    expect(await marked(page)).toBe('a [^label|](https://a.test)');
  });
}

test('a read-only editor can be copied but not cut', async ({ page }) => {
  await mountEditor(page, 'one **two** three', { readOnly: true });
  await body(page).getByText('two').dblclick();
  expect(await copy(page)).toBe('**two**');
  await page.evaluate(() => navigator.clipboard.writeText('nothing was copied'));
  await page.keyboard.press(`${mod}+x`);
  expect(await source(page)).toBe('one **two** three');
  expect(await changes(page)).toEqual([]);
});

test('text dropped from elsewhere is inserted where it lands', async ({ page }) => {
  await mountEditor(page, 'draft');
  await hand(page, 'drop', { text: 'one\r\ntwo ' });
  expect(await source(page)).toBe('one\ntwo draft');
  expect(await files(page)).toEqual([]);
  await page.keyboard.press(`${mod}+z`);
  expect(await source(page)).toBe('draft');
});

test('a dragged label takes its destination along', async ({ page }) => {
  await mountEditor(page, 'a [label](https://a.test) b\n\nend');
  await select(page, 'a [^label|](https://a.test) b\n\nend');
  const from = (await body(page).locator('.md-link').boundingBox())!;
  const to = (await body(page).getByText('end').boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  // Moving at once would start a new selection. macOS needs the button held to drag text.
  await page.waitForTimeout(250);
  await page.mouse.move(to.x + 100, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => source(page)).toBe('a  b\n\nend[label](https://a.test)');
});
