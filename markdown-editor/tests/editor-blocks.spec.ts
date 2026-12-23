import { expect, test } from '@playwright/test';
import { body, expectFaithful, marked, mountEditor, shown } from './editor-helpers.ts';

test('each block is drawn with its native element and without its syntax', async ({ page }) => {
  await mountEditor(
    page,
    [
      '## Title ##',
      '',
      'Setext',
      '===',
      '',
      '- one',
      '  - nested',
      '',
      '7. seven',
      '7. eight',
      '',
      '> quoted',
      '> line',
      '>',
      '> > deeper',
      '',
      '```js',
      'let a = 1;',
      '',
      'let b;',
      '```',
      '',
      '    indented',
      '      more',
      '',
      '| North | South |',
      '| :-: | --- |',
      '| **East** | |',
      '',
      '---',
      '',
      'last',
    ].join('\n')
  );
  await expectFaithful(page);
  const visible = (selector: string) =>
    body(page).evaluate(
      (root, selector) =>
        Array.from(root.querySelectorAll<HTMLElement>(selector), (el) => el.innerText.trim()),
      selector
    );
  expect(await visible('h2')).toEqual(['Title']);
  expect(await visible('h1')).toEqual(['Setext']);
  expect(await visible('ul > li > ul > li')).toEqual(['nested']);
  expect(await visible('ol > li')).toEqual(['seven', 'eight']);
  expect(await visible('.md-group > blockquote > p')).toEqual(['quoted\nline']);
  expect(await visible('blockquote > blockquote > p')).toEqual(['deeper']);
  expect(await visible('pre')).toEqual(['let a = 1;\n\nlet b;', 'indented\n  more']);
  expect(await visible('th')).toEqual(['North', 'South']);
  expect(await visible('td')).toEqual(['East', '']);
  expect(await shown(page)).not.toMatch(/[#=>`|*-]{2}|js|7\./);
});

test('lists draw bullets and computed ordinals', async ({ page }) => {
  await mountEditor(page, '- one\n\n5. five\n5. six');
  const drawn = await body(page).evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>('li .md-bullet'), (marker) => {
      const { display, listStyleType, counterSet } = getComputedStyle(marker, '::before');
      return [display, listStyleType, counterSet].join(' / ');
    })
  );
  expect(drawn).toEqual([
    'list-item / disc / list-item 1',
    'list-item / decimal / list-item 5',
    'list-item / decimal / list-item 6',
  ]);
});

test('an ordered list resumes below an unindented paragraph', async ({ page }) => {
  await mountEditor(page, '1. First item that wraps\nonto this line.\n2. Second item.');
  const editor = body(page);
  await expect(editor.locator('ol > li')).toHaveText([
    '1. First item that wraps',
    '2. Second item.',
  ]);
  await expect(editor.locator('p').filter({ hasText: 'onto this line.' })).toHaveText(
    'onto this line.'
  );
  expect(
    await editor
      .locator('ol > li .md-bullet')
      .last()
      .evaluate((marker) => {
        const { listStyleType, counterSet } = getComputedStyle(marker, '::before');
        return [listStyleType, counterSet];
      })
  ).toEqual(['decimal', 'list-item 2']);
  await expectFaithful(page);
});

test('Windows line endings in a draft are kept and draw one break each', async ({ page }) => {
  await mountEditor(page, 'one\ntwo\n\nthree');
  const expected = await shown(page);
  await mountEditor(page, 'one\r\ntwo\r\n\r\nthree');
  await expectFaithful(page);
  expect(await shown(page)).toBe(expected);
});

test('a code block typed key by key', async ({ page }) => {
  await mountEditor(page, '');
  await body(page).focus();
  await page.keyboard.type('```');
  await page.keyboard.press('Enter');
  expect(await marked(page)).toBe('```\n|');
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  expect(await marked(page)).toBe('```\none\n\n|');
  await page.keyboard.type('```');
  await page.keyboard.press('Enter');
  await page.keyboard.type('after');
  expect(await marked(page)).toBe('```\none\n\n```\nafter|');
  await expectFaithful(page);
});

test('a draft shows the same after an edit as when it is opened', async ({ page }) => {
  const draft =
    '# T\n\na **b** [c](http://d.e)\n\n- f\n  - `g`\n\n\n> h\n> i\n\n| j |\n| - |\n| k |\n\n---\n\n```\nl\n```\n\nm *n*\n';
  await mountEditor(page, draft);
  const [checked, ...differences] = await page.evaluate((draft) => {
    const mount = (source: string) => {
      const host = document.body.appendChild(document.createElement('div'));
      const ignore = () => undefined;
      const flags = { label: '', spellcheck: false, readOnly: false };
      const editor = window.harness.mount(host, {
        source,
        ...flags,
        onChange: ignore,
        onFiles: ignore,
      });
      return { ...editor, root: host.firstElementChild! };
    };
    /** The editor's page with the cursor at an offset. */
    const look = ({ root, focus }: ReturnType<typeof mount>, offset: number) => {
      focus();
      const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (texts.nextNode() && offset > (texts.currentNode as Text).length)
        offset -= (texts.currentNode as Text).length;
      getSelection()!.collapse(texts.currentNode, offset);
      document.dispatchEvent(new Event('selectionchange'));
      return root.innerHTML.replace(/ (class|style)=""/g, '');
    };

    const edited = mount(draft);
    const found: unknown[] = [];
    let checked = 0;
    for (let at = 0; at <= draft.length; at++) {
      for (const text of ['x', '\n\n', '# ']) {
        const source = draft.slice(0, at) + text + draft.slice(at);
        const cursor = (at * 37 + text.length) % source.length;
        edited.replaceDocument(draft);
        edited.replaceDocument(source);
        const opened = mount(source);
        if (look(edited, cursor) !== look(opened, cursor)) found.push([source, cursor]);
        opened.destroy();
        checked++;
      }
    }
    return [checked, ...found];
  }, draft);
  expect(differences).toEqual([]);
  expect(checked).toBe((draft.length + 1) * 3);
});
