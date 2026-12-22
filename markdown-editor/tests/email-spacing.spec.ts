import { expect, test, type Page } from '@playwright/test';
import { mountEditor } from './editor-helpers.ts';

const lineHeight = 14.5 * 1.5;

interface Pane {
  height: number;
  /** The top of each capitalised word and of each quote's border, with its bottom. */
  tops: Record<string, number>;
}

/** Shows the email of the current draft in viewer styles, and measures it and the editor. */
async function measure(page: Page): Promise<{ editor: Pane; email: Pane }> {
  return page.evaluate(async () => {
    const root = document.querySelector<HTMLElement>('[role=textbox]')!;
    const frame = document.createElement('iframe');
    frame.style.cssText = `width:${root.clientWidth}px;height:3000px;border:0;display:block`;
    // The wrapper keeps the outer margins inside, as the editor does.
    frame.srcdoc =
      '<!doctype html><link rel="stylesheet" href="/playground/viewer.css">' +
      `<div style="display:flow-root">${window.harness.renderEmail(window.editor.getDocument())}</div>`;
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve));
    document.body.append(frame);
    await loaded;
    const inspect = (pane: HTMLElement) => {
      const { top, height } = pane.getBoundingClientRect();
      const tops: Record<string, number> = {};
      const texts = pane.ownerDocument.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode as Text;
        for (const { 0: word, index } of text.data.matchAll(/[A-Z]\w+/g)) {
          const range = pane.ownerDocument.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          tops[word] = range.getBoundingClientRect().top - top;
        }
      }
      for (const [i, quote] of pane.querySelectorAll('blockquote').entries()) {
        const box = quote.getBoundingClientRect();
        tops[`quote ${i} top`] = box.top - top;
        tops[`quote ${i} bottom`] = box.bottom - top;
      }
      return { height, tops };
    };
    const panes = {
      editor: inspect(root),
      email: inspect(frame.contentDocument!.querySelector('div')!),
    };
    frame.remove();
    return panes;
  });
}

async function open(page: Page, draft: string) {
  await mountEditor(page, draft);
  return measure(page);
}

test('every blank line after the first adds a line to the email', async ({ page }) => {
  const heights: number[] = [];
  for (const count of [1, 2, 3, 4, 6]) {
    const { email } = await open(page, `Alpha\n${'\n'.repeat(count)}Bravo`);
    heights.push(email.tops.Bravo - email.tops.Alpha);
  }
  // The margins of two paragraphs share their space until a line stands between them.
  const [one, two, three, four, six] = heights;
  expect(one).toBeCloseTo(lineHeight + 14.5, 0);
  expect(two - one).toBeCloseTo(lineHeight + 14.5, 0);
  expect(three - two).toBeCloseTo(lineHeight, 0);
  expect(four - three).toBeCloseTo(lineHeight, 0);
  expect(six - four).toBeCloseTo(2 * lineHeight, 0);
});
