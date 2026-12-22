import { expect, test, type Page } from '@playwright/test';
import {
  marked,
  mod,
  mountEditor,
  select,
  selectedRange,
  selectRange,
  shown,
  source,
} from './editor-helpers.ts';

const isMac = process.platform === 'darwin';
const lineKeys = [['Home', 'End'], ...(isMac ? [['Meta+ArrowLeft', 'Meta+ArrowRight']] : [])];
const [documentStart, documentEnd] = isMac
  ? ['Meta+ArrowUp', 'Meta+ArrowDown']
  : ['Control+Home', 'Control+End'];

/** Mounts a draft in a pane that scrolls, where a Mac uses Home and End for scrolling. */
async function mountInPane(page: Page, draft: string) {
  await mountEditor(page, `${draft}\n\n${'after\n\n'.repeat(40)}`);
  await page
    .locator('#host')
    .evaluate((host: HTMLElement) => (host.style.cssText = 'height:200px;overflow-y:auto'));
}

const press = async (page: Page, key: string) => {
  await page.keyboard.press(key);
  await page.evaluate(() => new Promise(requestAnimationFrame));
};

/** The first line of the draft with the selection marked in it. */
const line = async (page: Page) => (await marked(page)).split('\n\nafter')[0];

for (const [home, end] of lineKeys) {
  for (const [draft, atStart, atEnd] of [
    ['one t|wo', '|one two', 'one two|'],
    ['- one t|wo', '- |one two', '- one two|'],
    // The line ends in syntax that is hidden until the cursor touches it.
    ['one| **two**', '|one **two**', 'one **two**|'],
    [
      '**one** t|wo [l](https://a.test)',
      '|**one** two [l](https://a.test)',
      '**one** two [l](https://a.test)|',
    ],
    ['- **one** t|wo ~~x~~', '- |**one** two ~~x~~', '- **one** two ~~x~~|'],
    ['one\nt|wo\nthree', 'one\n|two\nthree', 'one\ntwo|\nthree'],
    ['# T|wo #', '|# Two #', '# Two #|'],
    ['> on|e', '> |one', '> one|'],
  ]) {
    test(`${home} and ${end} in ${JSON.stringify(draft)}`, async ({ page }) => {
      await mountInPane(page, draft.replace('|', ''));
      await select(page, draft);
      await press(page, end);
      expect(await line(page)).toBe(atEnd);
      await press(page, end);
      expect(await line(page)).toBe(atEnd);
      await select(page, draft);
      await press(page, home);
      expect(await line(page)).toBe(atStart);
    });
  }

  for (const [draft, atText, atMarker] of [
    ['> - on|e', '> - |one', '> |- one'],
    ['- > on|e', '- > |one', '|- > one'],
    ['> > on|e', '> > |one', '> > |one'],
  ])
    test(`${home} again shows only list markers in ${JSON.stringify(draft)}`, async ({ page }) => {
      await mountInPane(page, draft.replace('|', ''));
      await select(page, draft);
      const stops = [];
      for (let i = 0; i < 3; i++) {
        await press(page, home);
        stops.push(await line(page));
        expect(await shown(page)).not.toContain('>');
      }
      expect(stops).toEqual([atText, atMarker, atMarker]);
      expect((await shown(page)).includes('-')).toBe(draft.includes('-'));
    });

  test(`Shift extends the selection with ${home} and ${end}`, async ({ page }) => {
    await mountInPane(page, 'one two **three**');
    await select(page, 'one |two **three**');
    await press(page, `Shift+${end}`);
    expect(await line(page)).toBe('one ^two **three**|');
    await mountInPane(page, '**one** two three');
    await select(page, '**one** two| three');
    await press(page, `Shift+${home}`);
    expect(await line(page)).toBe('|**one** two^ three');
  });

  test(`${home} and ${end} stay on a line that is wrapped`, async ({ page }) => {
    const text = 'word '.repeat(60).trim();
    await mountInPane(page, text);
    await page.locator('#host').evaluate((host: HTMLElement) => (host.style.width = '300px'));
    await selectRange(page, 150);
    await press(page, home);
    const start = (await line(page)).indexOf('|');
    await press(page, home);
    expect((await line(page)).indexOf('|')).toBe(start);
    await selectRange(page, 150);
    await press(page, end);
    const stop = (await line(page)).indexOf('|');
    expect(start).toBeGreaterThan(0);
    expect(start).toBeLessThan(150);
    expect(stop).toBeGreaterThan(150);
    expect(stop - start).toBeLessThan(60);
  });
}

// Only the source of typed text tells where the cursor is, because hidden markers have no width.
for (const [draft, keys, typed] of [
  ['> > a\n> b|', [documentStart], '> > xa\n> b'],
  ['> - a|', [documentStart], '> x- a'],
  ['> > ab|', ['Home', 'Home'], '> > xab'],
  ['> |a', ['ArrowLeft'], '> xa'],
  ['a|\n> > b', ['ArrowRight'], 'a\n> > xb'],
  ['a\n> > |b', ['ArrowLeft'], 'ax\n> > b'],
  ['> a\n> \n> |b', ['ArrowUp'], '> a\n> x\n> b'],
  ['> a\n>|\n> b', ['ArrowDown'], '> a\n>\n> xb'],
  ['> a\n> |b', ['Shift+ArrowLeft'], '> axb'],
  ['> a|\n> b', ['Shift+ArrowRight'], '> axb'],
  ['> ab|c', ['Shift+Home', 'Shift+Home'], '> xc'],
  ['> ab|c', [`Shift+${documentStart}`], '> xc'],
  ['> a\n> |b', [`${mod}+a`], 'x'],
] as const)
  test(`typing after ${keys.join(' and ')} in ${JSON.stringify(draft)} leaves the quote markers in front`, async ({
    page,
  }) => {
    await mountEditor(page, draft.replace('|', ''));
    await select(page, draft);
    for (const key of keys) await press(page, key);
    await page.keyboard.type('x');
    expect(await source(page)).toBe(typed);
  });

test('the first cursor in a draft is behind its quote markers', async ({ page }) => {
  await mountEditor(page, '> > a');
  await page.evaluate(() => window.editor.focus());
  await page.keyboard.type('x');
  expect(await source(page)).toBe('> > xa');

  await mountEditor(page, 'a');
  await select(page, '|a');
  await page.evaluate(() => window.editor.replaceDocument('> b'));
  await page.keyboard.type('x');
  expect(await source(page)).toBe('> xb');
});

test('up and down keep their column in quotes', async ({ page }) => {
  const draft = 'aaaaaaaaaa|\n> bbbbbbbbbb\n> \n> > cccccccccc\n>\n\ndddddddddd';
  await mountEditor(page, draft.replace('|', ''));
  await select(page, draft);
  for (let i = 0; i < 6; i++) await press(page, 'ArrowDown');
  expect(await marked(page)).toBe(`${draft.replace('|', '')}|`);
});

test('Ctrl+A and Ctrl+E go to the edges of the line on a Mac', async ({ page }) => {
  test.skip(!isMac, 'Ctrl+A selects everything elsewhere');
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
  );
  await mountEditor(page, '- one **two**');
  await select(page, '- on|e **two**');
  await press(page, 'Control+e');
  expect(await marked(page)).toBe('- one **two**|');
  await press(page, 'Control+a');
  expect(await marked(page)).toBe('- |one **two**');
  await press(page, 'Control+a');
  expect(await marked(page)).toBe('|- one **two**');
});

test('End stays in front of the backslash of a hard break', async ({ page }) => {
  await mountEditor(page, 'one **two**\\\nthree');
  await select(page, 'on|e **two**\\\nthree');
  await press(page, 'End');
  await page.keyboard.type('x');
  expect(await source(page)).toBe('one **two**x\\\nthree');
});

test('keys for the start and the end of the draft collapse a selection', async ({ page }) => {
  await mountEditor(page, 'one two');
  await select(page, 'one ^two|');
  await press(page, documentEnd);
  expect(await marked(page)).toBe('one two|');
  await select(page, '|one^ two');
  await press(page, documentStart);
  expect(await marked(page)).toBe('|one two');
});

test('keys for the start and the end of the draft pass hidden syntax', async ({ page }) => {
  const draft = '- one\n\ntwo\n\n**three**';
  await mountEditor(page, draft);
  await select(page, '- one\n\nt|wo\n\n**three**');
  await press(page, documentEnd);
  expect(await marked(page)).toBe(`${draft}|`);
  await press(page, documentStart);
  expect(await marked(page)).toBe(`|${draft}`);
  await press(page, `Shift+${documentEnd}`);
  await page.keyboard.type('x');
  expect(await source(page)).toBe('x');
});

for (const shift of ['', 'Shift+'])
  for (const [draft, first] of [
    ['a\n\n| b |\n| - |\n| c |\n\nd', 0],
    ['    e\n\n| b |\n| - |\n| c |\n\n---\n\nd', 4],
    ['> a\n>\n> | b |\n> | - |\n> | c |\n>\n> d', 2],
    ['| b |\n| - |\n| c |', 0],
  ] as const) {
    const name = `every press of ${shift}Right and ${shift}Left moves on in ${JSON.stringify(draft)}`;
    test(name, async ({ page }) => {
      await mountEditor(page, draft);
      const lastStop = async (start: number, key: string) => {
        await selectRange(page, start);
        for (let before = -1; ; ) {
          const { head } = await selectedRange(page);
          if (head === before) return head;
          before = head;
          await press(page, shift + key);
        }
      };
      expect(await lastStop(first, 'ArrowRight')).toBe(draft.length);
      expect(await lastStop(draft.length, 'ArrowLeft')).toBe(first);
    });
  }

test('clicking beside a table puts the cursor in its text', async ({ page }) => {
  await mountEditor(page, 'a\n\n| b |\n| - |\n| c |');
  const cell = (await page.getByText('c', { exact: true }).boundingBox())!;
  await page.mouse.click(cell.x + 200, cell.y + cell.height / 2);
  const { head } = await selectedRange(page);
  await page.keyboard.type('x');
  expect((await source(page)).indexOf('x')).toBe(head);
  expect(await page.evaluate(() => getSelection()!.focusNode!.nodeType === Node.TEXT_NODE)).toBe(
    true
  );
});

test('End reaches the end of a line that an edit above has moved', async ({ page }) => {
  await mountEditor(page, 'a b\n\nsee **two**');
  await select(page, '^a |b\n\nsee **two**');
  await page.keyboard.press('Backspace');
  await page.getByText('see').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('End');
  expect(await marked(page)).toBe('b\n\nsee **two**|');
});

for (const how of ['Shift+Tab', 'the host']) {
  test(`${how} returns to the selection after typing in another field`, async ({ page }) => {
    await mountEditor(page, 'one **two** three');
    await page.evaluate(() => document.body.append(document.createElement('input')));
    await page.locator('#after').evaluate((button) => button.remove());
    await select(page, 'one **^two|** three');
    await page.locator('input').click();
    await page.keyboard.type('subject');
    if (how === 'the host') await page.evaluate(() => window.editor.focus());
    else await page.keyboard.press(how);
    expect(await marked(page)).toBe('one **^two|** three');
    await page.keyboard.type('2');
    expect(await marked(page)).toBe('one **2|** three');
  });
}

test('a click into the draft goes where it points after typing in another field', async ({
  page,
}) => {
  await mountEditor(page, 'one two\n\nthree');
  await page.evaluate(() => document.body.append(document.createElement('input')));
  await select(page, 'one| two\n\nthree');
  await page.locator('input').click();
  await page.getByText('three').click({ position: { x: 1, y: 5 } });
  await page.keyboard.type('x');
  expect(await marked(page)).toBe('one two\n\nx|three');
});

test('a selection that a screen reader makes from another field is kept', async ({ page }) => {
  await mountEditor(page, 'one two\n\nthree');
  await page.evaluate(() => document.body.append(document.createElement('input')));
  await select(page, 'one| two\n\nthree');
  await page.locator('input').click();
  await page
    .getByText('three')
    .evaluate((line) => getSelection()!.collapse(line.firstChild, 'thr'.length));
  await page.keyboard.type('x');
  expect(await marked(page)).toBe('one two\n\nthrx|ee');
});
