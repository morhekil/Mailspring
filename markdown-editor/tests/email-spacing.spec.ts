import { expect, test, type Page } from '@playwright/test';
import { body, mountEditor, select, source } from './editor-helpers.ts';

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

function expectSamePlaces({ editor, email }: { editor: Pane; email: Pane }, draft: string) {
  expect(Object.keys(editor.tops), draft).toEqual(Object.keys(email.tops));
  for (const [name, top] of Object.entries(email.tops))
    expect(Math.abs(editor.tops[name] - top), `${name} in ${JSON.stringify(draft)}`).toBeLessThan(
      1
    );
  expect(Math.abs(editor.height - email.height), `height of ${JSON.stringify(draft)}`).toBeLessThan(
    1
  );
}

for (const [name, marked] of Object.entries({
  paragraphs: 'Alpha\n*Bravo',
  'a heading and a paragraph': '## Alpha\n*Bravo',
  'a paragraph and a heading': 'Alpha\n*### Bravo',
  'a paragraph and a list': 'Alpha\n*- Bravo',
  'list items': '- Alpha\n*- Bravo',
  'a list and a paragraph': '- Alpha\n*## Bravo',
  'a quote and a paragraph': '> Alpha\n*Bravo',
  'quoted paragraphs': '> Alpha\n*> Bravo',
  'code and a paragraph': '```\nAlpha\n```\n*Bravo',
  'a table and a heading': '| Alpha |\n| - |\n*# Bravo',
  'a rule and a paragraph': 'Alpha\n\n---\n*Bravo',
})) {
  test(`every blank line between ${name} is one line high`, async ({ page }) => {
    const prefix = name.startsWith('quoted') ? '>\n' : '\n';
    const gaps = [];
    for (const count of [1, 2, 3, 6]) {
      const { editor, email } = await open(page, marked.replace('*', prefix.repeat(count)));
      gaps.push([editor, email].map(({ tops }) => tops.Bravo - tops.Alpha - count * lineHeight));
    }
    for (const [editor, email] of gaps) {
      expect(editor).toBeCloseTo(gaps[0][0], 0);
      expect(email).toBeCloseTo(gaps[0][0], 0);
    }
    // Nothing else separates two paragraphs.
    if (/^(quoted )?paragraphs$/.test(name)) expect(gaps[0][0]).toBeCloseTo(lineHeight, 0);
  });
}

/** Each draft with one, two and four blank lines at the mark. */
for (const [name, marked] of Object.entries({
  'between paragraphs': 'Alpha\n*Bravo',
  'after a heading': '## Alpha\n*Bravo',
  'before a heading': 'Alpha\n*## Bravo',
  'after a table': 'Alpha\n\n| North |\n| - |\n*Bravo',
  'around a rule': 'Alpha\n*---\n*Bravo',
  'after code': '```\nAlpha\n```\n*Bravo',
  'after a list': '- Alpha\n*Bravo',
  'between list items': '- Alpha\n*- Bravo',
  'inside a list item': '- Alpha\n*  Bravo\n- Charlie',
  'at the start': '*Alpha',
  'at the end': 'Alpha\n*',
  'at the end of a list': '- Alpha\n*',
  'in a quote': '> Alpha\n>*> Bravo\n\nCharlie',
  'at the start of a quote': 'Alpha\n\n>*> Bravo',
  'at the end of a quote': '> Alpha\n>*\nBravo',
  'after a quote': '> Alpha\n*Bravo',
  'in a nested quote': '> Alpha\n>\n> > Bravo\n> >*> > Charlie\n>\n> Delta',
  'after a nested quote': '> Alpha\n>\n> > Bravo\n>*> Charlie\n\nDelta',
})) {
  test(`blank lines ${name} are as high in the email as in the editor`, async ({ page }) => {
    const prefix = marked.match(/((?:> ?)+)\*/)?.[1] ?? '';
    for (const count of [1, 2, 4]) {
      const lines =
        Array(count)
          .fill(prefix && '')
          .join(`\n${prefix}`) + '\n';
      const draft = marked.replaceAll('*', lines);
      expectSamePlaces(await open(page, draft), draft);
    }
  });
}

/** How many quote borders run beside each word. */
const levels = ({ tops }: Pane) =>
  Object.fromEntries(
    Object.entries(tops)
      .filter(([name]) => !name.startsWith('quote'))
      .map(([word, top]) => {
        const isInside = (i: number) =>
          tops[`quote ${i} top`] <= top + 1 && top < tops[`quote ${i} bottom`];
        const quotes = Object.keys(tops).filter((name) => /^quote \d+ top$/.test(name));
        return [word, quotes.filter((_, i) => isInside(i)).length];
      })
  );

for (const [draft, expected] of [
  ['> Alpha\nBravo', { Alpha: 1, Bravo: 0 }],
  ['> > Alpha\n> Bravo\nCharlie', { Alpha: 2, Bravo: 1, Charlie: 0 }],
  ['> > Alpha\n> Bravo\n> > Charlie', { Alpha: 2, Bravo: 1, Charlie: 2 }],
  ['- > Alpha\n  Bravo\n- Charlie', { Alpha: 1, Bravo: 0, Charlie: 0 }],
  ['> - Alpha\n> Bravo\nCharlie', { Alpha: 1, Bravo: 1, Charlie: 0 }],
] as const)
  test(`only written markers draw quote borders in ${JSON.stringify(draft)}`, async ({ page }) => {
    const panes = await open(page, draft);
    expect(levels(panes.editor)).toEqual(expected);
    expect(levels(panes.email)).toEqual(expected);
    expectSamePlaces(panes, draft);
  });

for (const [draft, isInItem] of [
  ['- Alpha\nBravo', false],
  ['- Alpha\n  Bravo', true],
  ['1. Alpha\n   - Charlie\nBravo', false],
  ['> - Alpha\n> Bravo', false],
  ['> - Alpha\n>   Bravo', true],
] as const)
  test(`only indentation keeps a line in a list item in ${JSON.stringify(draft)}`, async ({
    page,
  }) => {
    const panes = await open(page, draft);
    expectSamePlaces(panes, draft);
    const items = await page.evaluate(() => {
      const email = new DOMParser().parseFromString(
        window.harness.renderEmail(window.editor.getDocument()),
        'text/html'
      );
      return [document.querySelector('[role=textbox]')!, email.body].map((root) =>
        Array.from(root.querySelectorAll('li'), (item) => item.textContent!.includes('Bravo'))
      );
    });
    for (const inItems of items) expect(inItems.includes(true)).toBe(isInItem);
  });

test('a draft with only blank lines is as high in the email as in the editor', async ({ page }) => {
  for (const draft of ['', '\n', '\n\n\n', '> ', '> \n> \n> ']) {
    const { editor, email } = await open(page, draft);
    if (draft) expectSamePlaces({ editor, email }, draft);
    else expect(email.height).toBe(0);
  }
});

for (const draft of [
  '```\nAlpha\n',
  '```\nAlpha\n\n\n',
  '> ```\n> Alpha\n> ',
  '> ```\n> Alpha\n\nBravo',
  '> ```\n> Alpha\n>\n\nBravo',
  '- ```\n  Alpha\n',
  '- ```\n  Alpha\n\n- Bravo',
])
  test(`unclosed code is as high in the email as in the editor: ${JSON.stringify(draft)}`, async ({
    page,
  }) => {
    expectSamePlaces(await open(page, draft), draft);
  });

test('blank lines all through a long draft are as high in the email as in the editor', async ({
  page,
}) => {
  const draft = Array.from({ length: 300 }, (_, i) => `Word${i}${'\n'.repeat(2 + (i % 3))}`).join(
    ''
  );
  expectSamePlaces(await open(page, draft), 'a long draft');
});

for (const [name, before] of Object.entries({
  'between paragraphs': 'Alpha|\n\nBravo',
  'in a nested quote': '> > Alpha|\n>\n> Bravo',
  'at the end': 'Alpha|',
  'at the start': '|Alpha',
})) {
  test(`pressing Enter ${name} spaces out the editor and the email alike`, async ({ page }) => {
    await mountEditor(page, before.replace('|', ''));
    await select(page, before);
    const key = name.includes('quote') ? 'Shift+Enter' : 'Enter';
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press(key);
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      expectSamePlaces(await measure(page), await source(page));
      await body(page).focus();
    }
  });
}
