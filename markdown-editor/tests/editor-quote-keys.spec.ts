import { expect, test, type Page } from '@playwright/test';
import { renderEmail } from '../email.ts';
import { parse } from '../parser.ts';
import {
  body,
  expectFaithful,
  marked,
  mod,
  mountEditor,
  select,
  source,
} from './editor-helpers.ts';

const above = `> I'm worried the workshops are too short.\n>\n`;
const last = '> > Last year they ran over by half an hour.';
const text = 'Can we start them earlier?';
const reply = `${above}${last}\n> > ${text}`;

/** Each line that a source should show as `level text`, where every `>` in front is a level. */
const expectedLines = (source: string) =>
  source.split('\n').map((line) => {
    const [markers] = line.match(/^(> ?)*/)!;
    return `${markers.replaceAll(' ', '').length} ${line.slice(markers.length).trim()}`;
  });

/** The lines of the draft on screen, with the borders that are drawn beside each. */
const editorLines = (page: Page) =>
  body(page).evaluate((root) => {
    const quotes = Array.from(root.querySelectorAll('blockquote'))
      .filter((quote) => parseFloat(getComputedStyle(quote).borderInlineStartWidth) > 0)
      .map((quote) => quote.getBoundingClientRect());
    return Array.from(root.querySelectorAll<HTMLElement>('p, .md-blank')).flatMap((block) => {
      const { top, height } = block.getBoundingClientRect();
      const lines = block.innerText.replace(/\n$/, '').split('\n');
      return lines.map((line, i) => {
        const middle = top + ((i + 0.5) * height) / lines.length;
        const level = quotes.filter((quote) => quote.top < middle && middle < quote.bottom).length;
        return `${level} ${line.trim()}`;
      });
    });
  });

/** The lines of the email, with the quotes around each. */
function emailLines(source: string): string[] {
  const lines: string[] = [];
  let level = 0;
  let line = '';
  for (const [part] of renderEmail(parse(source)).matchAll(/<[^>]*>|[^<]+/g)) {
    if (part.startsWith('<blockquote')) level++;
    else if (part === '</blockquote>') level--;
    else if (/^<(br|\/p)/.test(part)) {
      lines.push(`${level} ${line.replaceAll('&gt;', '>').trim()}`);
      line = '';
    } else if (!part.startsWith('<')) line += part.replaceAll('\n', '');
  }
  return lines;
}

/** Checks the source and cursor, and that the editor and the email show the level of each line. */
async function expectDraft(page: Page, draft: string, step: string) {
  expect(await marked(page), step).toBe(draft);
  const source = draft.replace('|', '');
  const lines = expectedLines(source);
  expect(await editorLines(page), `${step}, in the editor`).toEqual(lines);
  expect(emailLines(source), `${step}, in the email`).toEqual(source ? lines : []);
  await expectFaithful(page);
}

type Step = [key: string, draft: string];

async function pressAll(page: Page, start: string, steps: Step[]) {
  for (const [i, [key, draft]] of steps.entries()) {
    await page.keyboard.press(key);
    await expectDraft(page, start + draft, `after ${key}, key ${i + 1}`);
  }
}

async function start(page: Page, draft: string) {
  await mountEditor(page, draft.replace('|', ''));
  await select(page, draft);
  await expectDraft(page, draft, 'at first');
}

/** Clicks beside visible text, as a writer would. */
async function clickBeside(page: Page, words: string, side: 'before' | 'after') {
  const { x, y } = await body(page).evaluate(
    (root, { words, side }) => {
      const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (nodes.nextNode()) {
        const node = nodes.currentNode as Text;
        const at = node.data.indexOf(words);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + words.length);
        const { left, right, top, height } = range.getBoundingClientRect();
        return { x: side === 'before' ? left + 1 : right - 1, y: top + height / 2 };
      }
      throw new Error(`${words} is not shown`);
    },
    { words, side }
  );
  await page.mouse.click(x, y);
}

const undo = `${mod}+z`;
const redo = `${mod}+Shift+z`;

test('Enter in front of quoted text never takes it out of its quotes', async ({ page }) => {
  await mountEditor(page, reply);
  await clickBeside(page, 'Can', 'before');
  const after = (presses: number) => `${last}\n${'> > \n'.repeat(presses)}> > |${text}`;
  await expectDraft(page, above + after(0), 'after the click');
  await pressAll(
    page,
    above,
    [1, 2, 3, 4, 5].map((presses): Step => ['Enter', after(presses)])
  );
  await pressAll(
    page,
    above,
    [4, 3, 2, 1, 0].map((presses): Step => [undo, after(presses)])
  );
  await pressAll(
    page,
    above,
    [1, 2].map((presses): Step => [redo, after(presses)])
  );
});

for (const [key, result] of [
  ['Backspace', `${last}|\n> > ${text}`],
  ['Delete', `${last}\n> > |${text}`],
])
  test(`${key} on a blank quoted line reached with Up removes only that line`, async ({ page }) => {
    await mountEditor(page, reply);
    await clickBeside(page, 'Can', 'before');
    await page.keyboard.press('Enter');
    await pressAll(page, above, [
      ['ArrowUp', `${last}\n> > |\n> > ${text}`],
      [key, result],
      [undo, `${last}\n> > |\n> > ${text}`],
      [redo, result],
    ]);
  });

const presses: Step[] = [
  ['Enter', `${last}\n> > |\n> > ${text}`],
  ['Enter', `${last}\n> |\n> > ${text}`],
  ['Enter', `${last}\n\n|\n> > ${text}`],
];

for (const [way, reach] of [
  ['a click', (page: Page) => clickBeside(page, 'Can', 'before')],
  ['Down', (page: Page) => page.keyboard.press('ArrowDown')],
  [
    'Down, End and Home twice',
    async (page: Page) => {
      for (const key of ['ArrowDown', 'End', 'Home', 'Home']) await page.keyboard.press(key);
    },
  ],
] as const)
  test(`Enter leaves two quotes, and Backspace joins the text below after ${way}`, async ({
    page,
  }) => {
    await mountEditor(page, reply);
    await clickBeside(page, 'half an hour.', 'after');
    await pressAll(page, above, presses);
    await reach(page);
    const before = `${last}\n\n\n> > |${text}`;
    await expectDraft(page, above + before, `after ${way}`);
    await pressAll(page, above, [
      ['Backspace', `${last}\n\n\n> |${text}`],
      ['Backspace', `${last}\n\n\n|${text}`],
      ['Backspace', `${last}\n\n|${text}`],
      ['Backspace', `${last}\n|${text}`],
      ['Backspace', `${last}|${text}`],
      // An edit that changes a level is undone alone. Other quick deletions are undone together.
      [undo, `${last}\n|${text}`],
      [undo, `${last}\n\n\n|${text}`],
      [undo, `${last}\n\n\n> |${text}`],
      [undo, before],
      [redo, `${last}\n\n\n> |${text}`],
      [redo, `${last}\n\n\n|${text}`],
      [redo, `${last}\n|${text}`],
      [redo, `${last}|${text}`],
    ]);
  });

for (const [i, [, draft]] of presses.entries())
  test(`text typed after ${i + 1} times Enter has the level of its line, and so does the text below`, async ({
    page,
  }) => {
    await mountEditor(page, reply);
    await clickBeside(page, 'half an hour.', 'after');
    await pressAll(page, above, presses.slice(0, i + 1));
    await page.keyboard.type('New');
    const typed = draft.replace('|', 'New|');
    await expectDraft(page, above + typed, 'after typing');
    await pressAll(page, above, [
      [undo, draft],
      [redo, typed],
    ]);
  });

test('Backspace after Enter on a blank quoted line follows the levels, not the last key', async ({
  page,
}) => {
  await start(page, `${last}|\n> > ${text}`);
  await pressAll(page, '', [
    ...presses.slice(0, 2),
    ['Backspace', `${last}|\n> > ${text}`],
    ...presses,
    ['Backspace', `${last}\n|\n> > ${text}`],
    ['Backspace', `${last}|\n> > ${text}`],
  ]);
});

/** Two lines at every pair of levels, each blank or with text. */
const pairs = [0, 1, 2].flatMap((upper) =>
  [0, 1, 2].flatMap((lower) =>
    ['', 'up'].flatMap((up) => ['', 'low'].map((low) => ({ upper, lower, up, low })))
  )
);
const quoted = (level: number, line: string) => '> '.repeat(level) + line;

for (const level of [0, 1, 2])
  test(`Backspace at the start of a line at level ${level} removes a level that the line above does not have, or joins`, async ({
    page,
  }) => {
    for (const { upper, lower, up, low } of pairs.filter(({ lower }) => lower === level)) {
      await start(page, `${quoted(upper, up)}\n${quoted(lower, `|${low}`)}`);
      const result =
        lower > upper
          ? `${quoted(upper, up)}\n${quoted(lower - 1, `|${low}`)}`
          : quoted(upper, `${up}|${low}`);
      await pressAll(page, '', [['Backspace', result]]);
    }
  });

for (const level of [0, 1, 2])
  test(`Delete at the end of a line at level ${level} joins the text below without its markers`, async ({
    page,
  }) => {
    for (const { upper, lower, up, low } of pairs.filter(({ upper }) => upper === level)) {
      await start(page, `${quoted(upper, `${up}|`)}\n${quoted(lower, low)}`);
      await pressAll(page, '', [['Delete', quoted(upper, `${up}|${low}`)]]);
    }
  });

test('Backspace at the start of the draft removes one level at a time', async ({ page }) => {
  await start(page, '> > |one\n> > two');
  await pressAll(page, '', [
    ['Backspace', '> |one\n> > two'],
    ['Backspace', '|one\n> > two'],
    ['Backspace', '|one\n> > two'],
  ]);
});

for (const [name, draft, keys, result, ...undone] of [
  ['on an empty line', 'a\n|\nb', '>', 'a\n> |\nb'],
  ['in front of text', 'a\n|b\nc', '>', 'a\n> |b\nc'],
  ['in front of quoted text', '> a\n> |b\n> c', '>', '> a\n> > |b\n> c'],
  ['on a blank quoted line', '> a\n> |', '>', '> a\n> > |'],
  ['twice', 'a\n|b', '>>', 'a\n> > |b', 'a\n> |b'],
  ['with a space', 'a\n|', '> bc', 'a\n> bc|', 'a\n> |'],
  ['twice with spaces', 'a\n|', '> > b', 'a\n> > b|', 'a\n> > |', 'a\n> |'],
  ['with two spaces', 'a\n|', '>  b', 'a\n>  b|', 'a\n> |'],
  ['between words', 'a |b', '>', 'a >|b'],
  ['between quoted words', '> a |b', '> ', '> a > |b'],
])
  test(`> typed ${name}, with each level undone alone`, async ({ page }) => {
    await start(page, draft);
    await page.keyboard.type(keys);
    await expectDraft(page, result, 'after typing');
    const states = [result, ...undone, draft];
    await pressAll(page, '', [
      ...states.slice(1).map((state): Step => [undo, state]),
      ...states
        .slice(0, -1)
        .reverse()
        .map((state): Step => [redo, state]),
    ]);
  });

/** The texts of the list items and quotes in the editor or the email. */
const structure = (page: Page, html?: string) =>
  body(page).evaluate((root, html) => {
    let top: Element = root;
    if (html !== undefined) {
      top = document.createElement('div');
      top.innerHTML = html;
    }
    const texts = (selector: string) =>
      Array.from(top.querySelectorAll(selector), (element) =>
        element.textContent!.replace(/^\s*(> ?|- |\d+\. )+/gm, '').replace(/\s+/g, '')
      );
    return { items: texts('li'), quotes: texts('blockquote') };
  }, html);

test('Enter on an empty item in a quote removes its bullet, and then leaves the quote', async ({
  page,
}) => {
  const steps = ['> - a\n> - |', '> - a\n> |', '> - a\n\n|'];
  await mountEditor(page, '> - a');
  await select(page, '> - a|');
  for (const step of steps) {
    await page.keyboard.press('Enter');
    expect(await marked(page)).toBe(step);
  }
  for (const step of [...steps.slice(0, 2).reverse(), '> - a|']) {
    await page.keyboard.press(undo);
    expect(await marked(page)).toBe(step);
  }
});

for (const [draft, keys, item, quotes] of [
  ['> - a\n> - |', ['Enter'], 'a', ['anew']],
  ['> - a\n> - |', ['Enter', 'Enter'], 'a', ['a']],
  ['> - a\n>   |', [], 'anew', ['anew']],
  ['- a\n|', [], 'a', []],
  ['- a\n  |', [], 'anew', []],
  ['1. a\n|', [], 'a', []],
  ['1. a\n   |', [], 'anew', []],
] as const)
  test(`text typed after ${keys.length} times Enter in ${JSON.stringify(draft)} is ${
    item === 'a' ? 'outside' : 'inside'
  } the item`, async ({ page }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    for (const key of keys) await page.keyboard.press(key);
    await page.keyboard.type('new');
    const shown = { items: [item], quotes: [...quotes] };
    expect(await structure(page)).toEqual(shown);
    expect(await structure(page, renderEmail(parse(await source(page))))).toEqual(shown);
    await expectFaithful(page);
  });

for (const [draft, broken, items, quotes] of [
  ['- a|', '- a\n|', ['a'], []],
  ['- a|b', '- a\n|b', ['a'], []],
  ['- a|\n- c', '- a\n|\n- c', ['a', 'c'], []],
  ['1. a|', '1. a\n|', ['a'], []],
  ['- a\n  - b|', '- a\n  - b\n|', ['ab', 'b'], []],
  ['> - a|', '> - a\n|', ['a'], ['a']],
  ['> - a|b\n> - c', '> - a\n|b\n> - c', ['a', 'c'], ['a', 'c']],
] as const)
  test(`Shift+Enter leaves the list and its quotes in ${JSON.stringify(draft)}`, async ({
    page,
  }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    await page.keyboard.press('Shift+Enter');
    expect(await marked(page)).toBe(broken);
    await page.keyboard.type('new');
    const typed = broken.replace('|', 'new|');
    expect(await marked(page)).toBe(typed);
    const shown = { items: [...items], quotes: [...quotes] };
    expect(await structure(page)).toEqual(shown);
    expect(await structure(page, renderEmail(parse(await source(page))))).toEqual(shown);
    await expectFaithful(page);
    for (const [key, state] of [
      [undo, broken],
      [undo, draft],
      [redo, broken],
      [redo, typed],
    ]) {
      await page.keyboard.press(key);
      expect(await marked(page)).toBe(state);
    }
  });

test('text indented after Shift+Enter continues the item, and Backspace joins it', async ({
  page,
}) => {
  await mountEditor(page, '- a');
  await select(page, '- a|');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('  new');
  expect(await marked(page)).toBe('- a\n  new|');
  const shown = { items: ['anew'], quotes: [] };
  expect(await structure(page)).toEqual(shown);
  expect(await structure(page, renderEmail(parse(await source(page))))).toEqual(shown);
  await select(page, '- a\n  |new');
  await page.keyboard.press('Backspace');
  expect(await marked(page)).toBe('- a|new');
});

for (const [draft, result] of [
  ['- a\n- |', '- a\n\n|'],
  ['- a\n  - b\n  - |', '- a\n  - b\n- |'],
  ['> - a\n>   - b\n>   - |', '> - a\n>   - b\n> - |'],
])
  test(`Enter ends a plain or nested list as before in ${JSON.stringify(draft)}`, async ({
    page,
  }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    await page.keyboard.press('Enter');
    expect(await marked(page)).toBe(result);
  });

for (const [key, draft, result] of [
  ['Backspace', '> a^b\n> > c|d', '> a|d'],
  ['Delete', '> > a^b\nc|d', '> > a|d'],
  ['Enter', '> a^b\n> > c|d', '> a\n> |d'],
  ['>', 'a\n^b|c', 'a\n> |c'],
])
  test(`${key} replaces a selection and leaves no marker in ${JSON.stringify(draft)}`, async ({
    page,
  }) => {
    await mountEditor(page, draft.replace(/[|^]/g, ''));
    await select(page, draft);
    expect(await marked(page)).toBe(draft);
    await page.keyboard.press(key);
    await expectDraft(page, result, `after ${key}`);
    await page.keyboard.press(undo);
    expect(await marked(page)).toBe(draft);
  });

test('Enter on a blank quoted line below unquoted text adds no line', async ({ page }) => {
  await start(page, 'a\n> > |');
  await pressAll(page, '', [
    ['Enter', 'a\n> |'],
    ['Enter', 'a\n|'],
    [undo, 'a\n> |'],
  ]);
});

for (const [draft, result] of [
  ['> > one|two\n> > three', '> > one\n|two\n> > three'],
  ['> > |one\n> > two', '> > \n|one\n> > two'],
  ['> > one|\n> > two', '> > one\n|\n> > two'],
  ['> one\n> |\n> two', '> one\n> \n|\n> two'],
])
  test(`Shift+Enter puts what follows outside the quote in ${JSON.stringify(draft)}`, async ({
    page,
  }) => {
    await start(page, draft);
    await pressAll(page, '', [
      ['Shift+Enter', result],
      [undo, draft],
      [redo, result],
    ]);
  });

test('quote markers stay hidden wherever the cursor goes', async ({ page }) => {
  const draft = `|${reply}\n>\n> New\n\nAfter`;
  await mountEditor(page, draft.replace('|', ''));
  const lines = expectedLines(draft.replace('|', ''));
  await body(page).focus();
  for (const key of [`${mod}+ArrowUp`, 'Home', 'Home', ...Array(9).fill('ArrowDown')]) {
    await page.keyboard.press(key);
    await page.keyboard.press('Home');
    expect(await editorLines(page), key).toEqual(lines);
  }
  await clickBeside(page, 'Can', 'before');
  await pressAll(page, '', [
    ['Home', `${above}${last}\n> > |${text}\n>\n> New\n\nAfter`],
    ['Home', `${above}${last}\n> > |${text}\n>\n> New\n\nAfter`],
    ['ArrowLeft', `${above}${last}|\n> > ${text}\n>\n> New\n\nAfter`],
    ['ArrowRight', `${above}${last}\n> > |${text}\n>\n> New\n\nAfter`],
  ]);
});

test('a draft keeps its spacing and shows the level that each line states', async ({ page }) => {
  const draft = '>one\n>\n> \n>>two\n> > three\n> four\nfive\n>> six\n\nAfter';
  await mountEditor(page, draft);
  await select(page, `${draft}|`);
  await expectDraft(page, `${draft}|`, 'at first');
  expect(await page.evaluate(() => window.changes)).toEqual([]);
  await page.keyboard.type('!');
  await expectDraft(page, `${draft}!|`, 'after typing');
});
