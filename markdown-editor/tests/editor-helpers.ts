import { expect, type Page } from '@playwright/test';
import type { Editor, EditorOptions } from '../editor.ts';

declare global {
  interface Window {
    editor: Editor;
    /** The source reported by each `onChange` call. */
    changes: string[];
    /** The names of the files in each `onFiles` call. */
    files: string[][];
  }
}

export const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

type Options = Partial<Pick<EditorOptions, 'label' | 'spellcheck' | 'readOnly'>>;

export async function mountEditor(page: Page, source: string, options: Options = {}) {
  await page.goto('/harness.html');
  await page.evaluate(
    ({ source, options }) => {
      window.changes = [];
      window.files = [];
      window.editor = window.harness.mount(document.querySelector<HTMLElement>('#host')!, {
        source,
        label: 'Message body',
        spellcheck: false,
        readOnly: false,
        ...options,
        onChange: (changed) => window.changes.push(changed.source),
        onFiles: (files) => window.files.push(files.map(({ name }) => name)),
      });
    },
    { source, options }
  );
}

export const body = (page: Page) => page.getByRole('textbox', { name: 'Message body' });

export const source = (page: Page) => page.evaluate(() => window.editor.getDocument().source);

/** Places the cursor at `|`, or selects from `^` to `|`, both given in source text. */
export async function select(page: Page, marked: string) {
  const head = marked.replace('^', '').indexOf('|');
  const anchor = marked.includes('^') ? marked.replace('|', '').indexOf('^') : head;
  await body(page).focus();
  await page.evaluate(
    ({ anchor, head }) => {
      const root = document.querySelector('[role=textbox]')!;
      const find = (offset: number): [Node, number] => {
        const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let position = 0;
        let best: [Node, number] = [root, 0];
        while (texts.nextNode()) {
          const { data } = texts.currentNode as Text;
          const visible = (texts.currentNode.parentElement as HTMLElement).checkVisibility();
          if (visible && offset >= position && offset <= position + data.length)
            best = [texts.currentNode, offset - position];
          position += data.length;
        }
        return best;
      };
      getSelection()!.setBaseAndExtent(...find(anchor), ...find(head));
    },
    { anchor, head }
  );
}

/** The source with `|` at the cursor and, for a range, `^` at the end that stays put. */
export const marked = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('[role=textbox]')!;
    const offset = (node: Node, at: number) => {
      const range = document.createRange();
      range.setStart(root, 0);
      range.setEnd(node, at);
      return range.toString().length;
    };
    const { anchorNode, anchorOffset, focusNode, focusOffset } = getSelection()!;
    const anchor = offset(anchorNode!, anchorOffset);
    const head = offset(focusNode!, focusOffset);
    const { source } = window.editor.getDocument();
    const ends =
      anchor === head
        ? [[head, '|']]
        : [
            [anchor, '^'],
            [head, '|'],
          ];
    return (ends as [number, string][])
      .sort(([a], [b]) => b - a)
      .reduce((text, [at, mark]) => text.slice(0, at) + mark + text.slice(at), source);
  });

/** The text a reader sees, without syntax that is currently hidden. */
export const shown = (page: Page) => body(page).evaluate((root: HTMLElement) => root.innerText);

/** Every source character is in the DOM exactly once and in order. */
export async function expectFaithful(page: Page) {
  expect(await body(page).evaluate((root) => root.textContent)).toBe(await source(page));
}
