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
  await selectRange(page, anchor, head);
}

/** Selects between two source offsets. Syntax that they touch appears before they are exact. */
export async function selectRange(page: Page, anchor: number, head = anchor) {
  await body(page).focus();
  for (let i = 0; i < 2; i++)
    await page.evaluate(
      async ({ anchor, head }) => {
        const root = document.querySelector('[role=textbox]')!;
        const find = (offset: number): [Node, number] => {
          const nodes = document.createTreeWalker(
            root,
            NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
          );
          let position = 0;
          let best: [Node, number] = [root, 0];
          while (nodes.nextNode()) {
            const node = nodes.currentNode;
            const parent = node.parentElement!;
            if (node instanceof Text) {
              const { length } = node;
              if (parent.checkVisibility() && offset >= position)
                best = [node, Math.min(length, offset - position)];
              position += length;
            } else if (node.nodeName === 'BR' && parent.checkVisibility() && offset === position)
              best = [parent, [...parent.childNodes].indexOf(node as ChildNode)];
          }
          return best;
        };
        getSelection()!.setBaseAndExtent(...find(anchor), ...find(head));
        await new Promise(requestAnimationFrame);
      },
      { anchor, head }
    );
}

/** The source offsets of the browser's selection. */
export const selectedRange = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('[role=textbox]')!;
    const offset = (node: Node, at: number) => {
      const range = document.createRange();
      range.setStart(root, 0);
      range.setEnd(node, at);
      return range.toString().length;
    };
    const { anchorNode, anchorOffset, focusNode, focusOffset } = getSelection()!;
    return { anchor: offset(anchorNode!, anchorOffset), head: offset(focusNode!, focusOffset) };
  });

/** The source with `|` at the cursor and, for a range, `^` at the end that stays put. */
export async function marked(page: Page) {
  const { anchor, head } = await selectedRange(page);
  const marks: [number, string][] = [[head, '|']];
  if (anchor !== head) marks.push([anchor, '^']);
  return marks
    .sort(([a], [b]) => b - a)
    .reduce((text, [at, mark]) => text.slice(0, at) + mark + text.slice(at), await source(page));
}

/** The text a reader sees, without syntax that is currently hidden. */
export const shown = (page: Page) => body(page).evaluate((root: HTMLElement) => root.innerText);

/** Every source character is in the DOM exactly once and in order. */
export async function expectFaithful(page: Page) {
  expect(await body(page).evaluate((root) => root.textContent)).toBe(await source(page));
}

/** Where the caret is painted, or null if it is not. The selection does not tell. */
export async function paintedCaret(page: Page) {
  const image = await page.screenshot({
    caret: 'initial',
    style: '[role=textbox] { caret-color: rgb(255 0 0); caret-animation: manual }',
  });
  return page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: bitmap.width, height: bitmap.height });
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const pixels: number[] = [];
    for (let i = 0; i < data.length; i += 4)
      if (data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 0) pixels.push(i / 4);
    if (!pixels.length) return null;
    const rows = pixels.map((pixel) => Math.floor(pixel / bitmap.width));
    const left = Math.min(...pixels.map((pixel) => pixel % bitmap.width));
    return { left, top: rows[0], bottom: rows.at(-1)! + 1 };
  }, Array.from(image));
}
