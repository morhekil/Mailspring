import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backspace, deleteForward, enter } from '../commands.ts';
import { deletedRange } from '../deletion.ts';
import { cursorAt, replacement } from '../edits.ts';
import { parse } from '../parser.ts';

type Key = 'Enter' | 'Backspace' | 'Delete';

/** Presses a key in a source with `|` at the cursor. */
function press(key: Key, marked: string): string {
  const cursor = marked.indexOf('|');
  const source = marked.replace('|', '');
  const document = parse(source);
  const command = { Enter: enter, Backspace: backspace, Delete: deleteForward }[key];
  const here = { from: cursor, to: cursor };
  const deletion = `deleteContent${key === 'Delete' ? 'Forward' : 'Backward'}`;
  const { from, to, text, selection } =
    command(document, cursorAt(cursor)) ??
    (key === 'Enter'
      ? replacement(here, '\n')
      : replacement(deletedRange(document, cursor, deletion, here), ''));
  const edited = source.slice(0, from) + text + source.slice(to);
  return `${edited.slice(0, selection.head)}|${edited.slice(selection.head)}`;
}

function presses(key: Key, cases: [name: string, draft: string, ...states: string[]][]) {
  for (const [name, draft, ...expected] of cases)
    test(`${key}: ${name}`, () => {
      let state = draft;
      assert.deepEqual(
        expected.map(() => (state = press(key, state))),
        expected
      );
    });
}

presses('Enter', [
  [
    'text in a quote in an item never leaves the quote',
    '- > a\n  > |b',
    '- > a\n  > \n  > |b',
    '- > a\n  > \n  > \n  > |b',
  ],
  ['a quote that starts an item', '- > |a', '- > \n  > |a'],
  [
    'a blank line leaves the quotes in an item one at a time, but not the item',
    '- > > a\n  > > |',
    '- > > a\n  > |',
    '- > > a\n\n  |',
  ],
  ['a blank line leaves a quote in a quoted item', '> - > a\n>   > |', '> - > a\n>   |'],
  [
    'an empty quoted item loses its bullet, then its quote',
    '> - a\n> - |',
    '> - a\n> |',
    '> - a\n\n|',
  ],
  ['an empty numbered item in a quote', '> 1. a\n> 2. |', '> 1. a\n> |', '> 1. a\n\n|'],
  [
    'an empty item between quoted items',
    '> - a\n> - |\n> - b',
    '> - a\n> |\n> - b',
    '> - a\n\n|\n> - b',
  ],
  [
    'an empty item in nested quotes',
    '> > - a\n> > - |',
    '> > - a\n> > |',
    '> > - a\n> |',
    '> > - a\n\n|',
  ],
  [
    'an empty quoted item in an item stays in the outer item',
    '- > - a\n  > - |',
    '- > - a\n  > |',
    '- > - a\n\n  |',
  ],
  [
    'an empty item nested in a quoted item goes to the outer list first',
    '> - a\n>   - b\n>   - |',
    '> - a\n>   - b\n> - |',
    '> - a\n>   - b\n> |',
  ],
  ['an empty item without a quote still gets a line above', '- a\n- |', '- a\n\n|'],
  ['an empty item below a quote in another item', '- > a\n- |', '- > a\n\n|'],
  ['a quoted item gets an empty item above', '> - a\n> - |b', '> - a\n> - \n> - |b'],
  [
    'an empty line of code in a quoted item stays code',
    '- > ```\n  > |\n  > ```',
    '- > ```\n  > \n  > |\n  > ```',
  ],
  ['a quote marker in code is text', '```\n> |\n```', '```\n> \n|\n```'],
]);

presses('Backspace', [
  ['a line joins a line of the same quote in an item', '- > a\n  > |b', '- > a|b'],
  [
    'a deeper line in an item leaves one quote, then joins',
    '- > a\n  > > |b',
    '- > a\n  > |b',
    '- > a|b',
  ],
  ['a quote below the text of its item', '- a\n  > |b', '- a\n  |b', '- a|b'],
  [
    'a quote that starts an item goes before the marker of the item',
    '- > a\n- > |b',
    '- > a\n- |b',
    '- > a\n|b',
  ],
  ['a blank line of a quote in an item', '- > a\n  > |', '- > a|'],
  ['text below an item in the same quote', '> - a\n> |b', '> - a|b'],
  ['the marker of an item below a quote', '> a\n- |b', '> a\n|b'],
  ['a blank line below a quoted item', '- > a\n|\nb', '- > a|\nb'],
  ['a blank line below an item', '- a\n|\nb', '- a|\nb'],
  [
    'quoted code below a line with only a literal >',
    '> ```\n> >\n> |x\n> ```',
    '> ```\n> >|x\n> ```',
  ],
  [
    'code in an item below a line with only a literal >',
    '- ```\n  >\n  |x\n  ```',
    '- ```\n  >|x\n  ```',
  ],
  ['quoted indented code below a line with only a literal >', '>     >\n>     |x', '>     >|x'],
  ['a quote marker in code is text', '```\n> a\n> |b\n```', '```\n> a\n>|b\n```'],
]);

presses('Delete', [
  [
    'a blank line, then text of the item below its quote',
    '- > a|\n\n  b',
    '- > a|\n  b',
    '- > a|b',
  ],
  ['a line in fewer quotes in an item', '- > > a|\n  > b', '- > > a|b'],
  ['a line in more quotes in an item', '- > a|\n  > > b', '- > a|b'],
  ['an item below a quote', '> a|\n- b', '> a|b'],
  ['a blank quoted line below an item', '> - a|\n>\n> b', '> - a|\n> b'],
  [
    'a literal > in the next line of code stays',
    '> ```\n> a|\n> > b\n> ```',
    '> ```\n> a|> b\n> ```',
  ],
  ['a quote marker in code is text', '```\n> a|\n> b\n```', '```\n> a|> b\n```'],
]);

for (const draft of [
  '- > a\n  > |b',
  '- > > a\n  > > |b',
  '> - > a\n>   > |b',
  '> - a\n>\n> |b',
  '- > a\n  |b',
  '- a\n\n  > - b\n  >\n  > |c',
  '> a\n- |b',
  '> ```\n> >\n> |b\n> ```',
])
  test(`repeated Backspace in ${JSON.stringify(draft)} reaches the start`, () => {
    let state = draft;
    for (let i = 0; i < 2 * draft.length && !state.startsWith('|'); i++)
      state = press('Backspace', state);
    assert.match(state, /^\|/);
  });
