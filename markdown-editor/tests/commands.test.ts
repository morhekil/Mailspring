import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backspace, deleteForward, enter, keyCommands, lineBreak } from '../commands.ts';
import type { Command } from '../edits.ts';
import { renderEmail } from '../email.ts';
import { parse } from '../parser.ts';

/** Runs a command on a source with `|` at the cursor and `^` at the other end of a selection. */
function run(command: Command, marked: string): string {
  const head = marked.replace('^', '').indexOf('|');
  const anchor = marked.includes('^') ? marked.replace('|', '').indexOf('^') : head;
  const source = marked.replace(/[|^]/g, '');
  const edit = command(parse(source), { anchor, head });
  if (!edit) return 'nothing';
  const result = source.slice(0, edit.from) + edit.text + source.slice(edit.to);
  const ends: [number, string][] =
    edit.selection.anchor === edit.selection.head
      ? [[edit.selection.head, '|']]
      : [
          [edit.selection.anchor, '^'],
          [edit.selection.head, '|'],
        ];
  return ends
    .sort(([a], [b]) => b - a)
    .reduce((text, [at, mark]) => text.slice(0, at) + mark + text.slice(at), result);
}

function check(command: Command, cases: [name: string, before: string, after: string][]) {
  for (const [name, before, after] of cases)
    test(name, () => assert.equal(run(command, before), after));
}

check(enter, [
  ['Enter starts the next bullet', '- item|', '- item\n- |'],
  ['Enter keeps the bullet and its spacing', '*   item|', '*   item\n*   |'],
  ['Enter counts up from the number shown', '1. one\n1. two|', '1. one\n1. two\n3. |'],
  ['Enter keeps the delimiter of a number', '9) nine|', '9) nine\n10) |'],
  ['Enter moves the rest of the item down', '- one|two', '- one\n- |two'],
  ['Enter at the start of an item adds an empty one above', '- |one', '- \n- |one'],
  ['Enter replaces the selection', '- one^two|three', '- one\n- |three'],
  ['Enter continues a nested list', '- a\n  - b|', '- a\n  - b\n  - |'],
  ['Enter continues a list in a quote', '> - a|', '> - a\n> - |'],
  ['Enter continues a list that starts beside its parent', '- - a|', '- - a\n  - |'],
  ['Enter in the second paragraph of an item', '- a\n\n  b|', '- a\n\n  b\n- |'],
  ['Enter in code inside an item stays in the code', '- ```\n  x|', '- ```\n  x\n  |'],
  ['Enter on an empty item ends the list', '- one\n- |', '- one\n\n|'],
  ['Enter on an empty item between others', '- one\n- |\n- two', '- one\n\n|\n- two'],
  ['Enter on an empty item after a blank line', '- one\n\n- |', '- one\n\n|'],
  ['Enter on the only item leaves an empty draft', '- |', '|'],
  ['Enter on an empty number ends the list', '1. one\n2. |', '1. one\n\n|'],
  ['Enter on an empty item after a CRLF line ending', '- one\r\n- |', '- one\r\n\n|'],
  ['Enter on an empty item in a quote', '> - one\n> - |', '> - one\n>\n> |'],
  [
    'Enter on an empty nested item returns to its parent',
    '1. a\n   - b\n   - |',
    '1. a\n   - b\n2. |',
  ],
  ['Enter outside a list is ordinary', 'text|', 'nothing'],
  ['Enter below a list is ordinary', '- a\n\ntext|', 'nothing'],
  ['Enter in front of a marker is ordinary', '|- a', 'nothing'],
  ['Enter on the line after a list is ordinary', '- a\n\n|', 'nothing'],
]);

check(enter, [
  ['Enter continues a quote', '> a|', '> a\n> |'],
  ['Enter continues a nested quote', '> > a|\n>\n> b', '> > a\n> > |\n>\n> b'],
  ['Enter moves the rest of a quoted line down', '> one| two', '> one\n> | two'],
  ['Enter at the start of quoted text moves it down', '> a\n> |b', '> a\n> \n> |b'],
  ['Enter at the start of a quote moves its text down', '> |a', '> \n> |a'],
  ['Enter replaces a selection in a quote', '> a^b\n> c|d', '> a\n> |d'],
  ['Enter continues a quote that has no space after its markers', '>>a|', '>>a\n>> |'],
  ['Enter after a line that continues a quote without its marker', '> a\nb|', '> a\nb\n> |'],
  ['Enter after a line with too few markers', '> > a\n> b|', '> > a\n> b\n> > |'],
  ['Enter in front of a line without its marker', '> a\n|b', '> a\n>\n> |b'],
  ['Enter in front of a line with too few markers', '> > a\n> |b', '> > a\n> >\n> > |b'],
  ['Enter between two quote markers keeps the outer one', '> > a\n> |> b', '> > a\n> \n> |> b'],
  ['Enter continues a quote in a list item', '- > a|', '- > a\n  > |'],
  ['Enter below a list in a quote continues the quote', '> - a\n>\n> b|', '> - a\n>\n> b\n> |'],
  ['Enter in quoted code stays in the code', '> ```\n> a|\n> ```', '> ```\n> a\n> |\n> ```'],
  ['Enter on an empty line of quoted code', '> ```\n> a\n> |', '> ```\n> a\n> \n> |'],
  ['Enter after a quote is ordinary', '> a\n\n|', 'nothing'],
  ['Enter below a quote with a blank last line is ordinary', '> a\n> \n|', 'nothing'],
  ['Enter in front of a quote marker is ordinary', '> a\n|> b', 'nothing'],
]);

check(enter, [
  ['Enter on an empty quoted line leaves the quote', '> a\n> |', '> a\n\n|'],
  ['Enter on an empty nested line returns to the outer quote', '> > a\n> > |', '> > a\n>\n> |'],
  [
    'Enter leaves a nested quote in front of more of the outer one',
    '> > a\n> > |\n>\n> b',
    '> > a\n>\n> |\n>\n> b',
  ],
  ['Enter leaves a quote after a blank line of it', '> a\n>\n> |', '> a\n>\n|'],
  ['Enter on a quoted blank line between paragraphs', '> a\n>|\n> b', '> a\n\n|\n> b'],
  ['Enter in front of text below a blank line leaves the quote', '> a\n>\n> |b', '> a\n>\n|b'],
  ['Enter leaves one quote at a time', '> > a\n> > \n> > |b', '> > a\n> > \n> |b'],
  ['Enter leaves the outer quote too', '> > a\n> > \n> |b', '> > a\n> > \n|b'],
  ['Enter leaves a quote that starts below a blank line', 'a\n\n> |b', 'a\n\n|b'],
  ['Enter in the only line of a quote', '> |', '|'],
  ['Enter in the only line of a nested quote', '> > |', '> |'],
  ['Enter in a new nested quote below text', '> a\n> > |', '> a\n> |'],
  ['Enter leaves a quote in a list item but not the item', '- > a\n  > |', '- > a\n\n  |'],
  ['Enter in an empty quote at the start of an item', '- > |', '- |'],
  ['Enter leaves a quote after a list in it', '> - a\n> |', '> - a\n\n|'],
  ['Enter leaves a quote after closed code', '> ```\n> a\n> ```\n> |', '> ```\n> a\n> ```\n\n|'],
  ['Enter leaves a quote after a CRLF line ending', '> a\r\n> |', '> a\r\n\n|'],
]);

/** The kinds of the elements around the text `typed`, from the outside in. */
function around(source: string): string[] {
  const { children } = parse(source);
  const at = source.indexOf('typed');
  const path: string[] = [];
  for (let nodes = children; ; ) {
    const node = nodes.find(({ from, to }) => from <= at && at < to)!;
    if (!('children' in node)) return path;
    path.push(node.kind);
    nodes = node.children;
  }
}

/** Presses Enter, then types. */
const typedAfterEnter = (marked: string) => around(run(enter, marked).replace('|', 'typed'));

test('text typed after Enter in a quote is in the same quote', () => {
  assert.deepEqual(typedAfterEnter('> a|'), ['blockquote', 'paragraph']);
  assert.deepEqual(typedAfterEnter('> > a|'), ['blockquote', 'blockquote', 'paragraph']);
  assert.deepEqual(typedAfterEnter('> > a\n> b|'), ['blockquote', 'blockquote', 'paragraph']);
  assert.deepEqual(typedAfterEnter('> ```\n> a|\n> ```'), ['blockquote', 'codeBlock']);
});

test('line breaks can put a blank line between two paragraphs of a quote', () => {
  const twice = run(lineBreak, run(lineBreak, '> > a|')).replace('|', 'typed');
  assert.deepEqual(around(twice), ['blockquote', 'blockquote', 'paragraph']);
  assert.equal(renderEmail(parse(twice)).match(/<blockquote/g)!.length, 2);
  assert.equal(renderEmail(parse(twice)).match(/<p/g)!.length, 2);
});

test('text typed after leaving a quote is outside it', () => {
  assert.deepEqual(typedAfterEnter('> a\n> |'), ['paragraph']);
  assert.deepEqual(typedAfterEnter('> > a\n> > |'), ['blockquote', 'paragraph']);
  assert.deepEqual(typedAfterEnter('> > > a\n> > > |'), ['blockquote', 'blockquote', 'paragraph']);
  assert.deepEqual(typedAfterEnter('> > a\n> > |\n> b'), ['blockquote', 'paragraph']);
  assert.deepEqual(typedAfterEnter('- > a\n  > |'), ['list', 'listItem', 'paragraph']);
});

test('text that Backspace takes out of a quote is outside it', () => {
  const typed = (marked: string) => around(run(backspace, marked).replace('|', 'typed'));
  assert.deepEqual(typed('> a\n> |b'), ['paragraph']);
  assert.deepEqual(typed('> > a\n> > |b'), ['blockquote', 'paragraph']);
  assert.deepEqual(typed('> > a\n> |b'), ['blockquote', 'paragraph']);
  assert.deepEqual(typed('- > a\n  > |b'), ['list', 'listItem', 'paragraph']);
});

test('text typed after ending a list is outside it', () => {
  const kinds = parse('- one\n\nx').children.map(({ kind }) => kind);
  assert.ok(kinds.includes('list') && kinds.includes('paragraph'));
});

check(lineBreak, [
  ['a line break stays in the item', '- one|two', '- one\n  |two'],
  ['a line break stays in a quoted item', '> 1. one|', '> 1. one\n>    |'],
  ['a line break continues a quote', '> a|b', '> a\n> |b'],
  ['a line break continues a nested quote', '> > a|\n>\n> b', '> > a\n> > |\n>\n> b'],
  ['a line break on an empty quoted line stays in the quote', '> a\n> |', '> a\n> \n> |'],
  [
    'a line break on an empty nested line stays at its depth',
    '> > a\n> > |\n> b',
    '> > a\n> > \n> > |\n> b',
  ],
  ['a line break in front of text below a blank line', '> a\n>\n> |b', '> a\n>\n> \n> |b'],
  ['a line break on a quoted blank line stays in the quote', '> a\n>|\n> b', '> a\n>\n> |\n> b'],
  ['a line break in a quote in a list item', '- > a\n  > |', '- > a\n  > \n  > |'],
  ['a line break in quoted code stays in the code', '> ```\n> a|', '> ```\n> a\n> |'],
  ['a line break outside a list or quote is ordinary', 'one|', 'nothing'],
]);

check(backspace, [
  ['Backspace after a bullet removes it', '- |a', '|a'],
  ['Backspace after a nested number removes it', '- a\n  1. |b', '- a\n  |b'],
  ['Backspace after the first quote marker removes it', '> |a', '|a'],
  ['Backspace after a nested quote marker removes that one', '> > |a', '> |a'],
  ['Backspace takes a quoted line out of the quote', '> a\n> |b\n> c', '> a\n\n|b\n> c'],
  ['Backspace takes a nested line out of one quote', '> > a\n> > |b', '> > a\n>\n> |b'],
  ['Backspace takes a line with too few markers out of one quote', '> > a\n> |b', '> > a\n>\n> |b'],
  ['Backspace removes an empty quoted line', '> a\n> |', '> a|'],
  ['Backspace removes a quoted blank line', '> a\n>|\n> b', '> a|\n> b'],
  ['Backspace removes a blank line in front of its space', '> a\n>| \n> b', '> a|\n> b'],
  ['Backspace removes a blank line between its markers', '> > a\n> |> \n> > b', '> > a|\n> > b'],
  ['Backspace removes a blank line below another', '> a\n>\n> |\n> b', '> a\n>|\n> b'],
  ['Backspace removes a blank line after a CRLF line ending', '> a\r\n> |\r\n> b', '> a|\r\n> b'],
  ['Backspace removes a quoted blank line in a list item', '- > a\n  > |', '- > a|'],
  ['Backspace on the only line of a quote removes its marker', 'a\n\n> |', 'a\n\n|'],
  ['Backspace on the only line of a nested quote', '> a\n> > |', '> a\n> |'],
  ['Backspace on an empty line of quoted code', '> ```\n> a\n> |', '> ```\n> a|'],
  ['Backspace in a quote in a list item stays in the item', '- > a\n  > |b', '- > a\n\n  |b'],
  ['Backspace after the first quote marker in an item', '- > |a', '- |a'],
  ['Backspace after a bullet in a quote removes the bullet', '> - |a', '> |a'],
  ['Backspace after a bullet keeps the text out of a quote above', '> a\n- |b', '> a\n\n|b'],
  ['Backspace after a bullet below a nested quote', '> > a\n> - |b', '> > a\n>\n> |b'],
  ['Backspace after a bullet below a quote in a list', '- > a\n- |b', '- > a\n\n|b'],
  ['Backspace after a nested bullet below a quote', '- > a\n  - |b', '- > a\n\n  |b'],
  ['Backspace after a bullet below a quoted heading', '> # a\n- |b', '> # a\n|b'],
  ['Backspace joins a line of an item in a quote', '> - a\n>   |b', '> - a|b'],
  ['Backspace joins a line of quoted code', '> ```\n> a\n> |b\n> ```', '> ```\n> a|b\n> ```'],
  ['Backspace takes a quoted line without a marker out of the quote', '> a\n|b', '> a\n\n|b'],
  ['Backspace takes such a line out of one quote', '> > a\n|b', '> > a\n>\n> |b'],
  ['Backspace joins text to a quote that one line separates', '> a\n\n|b', '> a|b'],
  ['Backspace joins text to a nested quote', '> > a\n>\n|b', '> > a|b'],
  ['Backspace joins text below a separator with spaces', '> a\n  \n|b', '> a|b'],
  ['Backspace joins text to a quote in a list item', '- > a\n\n  |b', '- > a|b'],
  ['Backspace joins across CRLF line endings', '> a\r\n\r\n|b', '> a|b'],
  ['Backspace removes a blank line of a quote above', '> a\n>\n>\n|b', '> a\n>\n|b'],
  ['Backspace removes the marker of a quote above', '>\n|b', '|b'],
  ['Backspace removes a blank line above a heading', '> a\n>\n|# b', '> a\n|# b'],
  ['Backspace on a line that separates text from a quote', '> a\n|\nb', '> a|\n\nb'],
  ['Backspace on a quoted line that separates', '> > a\n>|\n> b', '> > a|\n>\n> b'],
  ['Backspace on a separator after a CRLF line ending', '> a\r\n|\r\nb', '> a|\r\n\r\nb'],
  ['Backspace on a blank line above another is ordinary', '> a\n|\n\nb', 'nothing'],
  ['Backspace on a blank line above a list is ordinary', '> a\n|\n- b', 'nothing'],
  ['Backspace on a blank line below a list is ordinary', '- a\n|\nb', 'nothing'],
  ['Backspace on a blank line below a quoted heading is ordinary', '> # a\n|\nb', 'nothing'],
  ['Backspace keeps a quote sign in quoted code', '> ```\n> >\n> |a', '> ```\n> >|a'],
  ['Backspace keeps a quote sign in code in a list item', '- ```\n  >\n  |a', '- ```\n  >|a'],
  ['Backspace below a quote sign in code is ordinary', '```\n>\n|a', 'nothing'],
  ['Backspace joins an indented line to the line above', '- a\n  |b', '- a|b'],
  ['Backspace takes a paragraph out of a quote', '> a\n>\n> |b', '> a\n>\n|b'],
  ['Backspace removes a blank line in an item', '- a\n\n  |b', '- a\n  |b'],
  ['Backspace joins across a CRLF line ending', '- a\r\n  |b', '- a|b'],
  ['Backspace takes the first line of indented code out of it', 'a\n\n    |b', 'a\n\n|b'],
  ['Backspace within a line is ordinary', '- a|b', 'nothing'],
  ['Backspace next to a revealed marker is ordinary', '-| a', 'nothing'],
  ['Backspace after a heading marker is ordinary', '# |a', 'nothing'],
  ['Backspace at the start of a plain line is ordinary', 'a\n|b', 'nothing'],
]);

check(deleteForward, [
  ['Delete joins the next item', '- a|\n- b', '- a|b'],
  ['Delete joins the next quoted line', '> a|\n> b', '> a|b'],
  ['Delete removes a blank quoted line', '> a|\n>\n> b', '> a|\n> b'],
  ['Delete joins across a CRLF line ending', '> a|\r\n> b', '> a|b'],
  ['Delete in front of a plain line is ordinary', 'a|\nb', 'nothing'],
  ['Delete within a line is ordinary', '- |ab', 'nothing'],
  ['Delete at the end is ordinary', '- a|', 'nothing'],
]);

const { b: bold, i: italic, k: link } = keyCommands;
const indent = keyCommands[']'];
const outdent = keyCommands['['];

check(indent, [
  ['indents an item under the one above', '- a\n- b|', '- a\n  - b|'],
  ['indents to the width of a number', '1. a\n2. b|', '1. a\n   1. b|'],
  ['indents to the width of a tab', '-\ta\n- b|', '-\ta\n    - b|'],
  ['joins the nested list above', '- a\n  1. x\n- b|', '- a\n  1. x\n  2. b|'],
  [
    'takes nested items and paragraphs along',
    '- a\n- b|\n  - c\n\n  d',
    '- a\n  - b|\n    - c\n\n    d',
  ],
  [
    'takes nested items along when the number shrinks',
    '9. a\n10. b|\n    - c',
    '9. a\n   1. b|\n      - c',
  ],
  ['indents inside a quote', '> - a\n> - b|', '> - a\n>   - b|'],
  ['indents each selected item once', '- a\n- ^b\n- c|', '- a\n  - ^b\n  - c|'],
  ['numbers the selected items', '1. a\n2. ^b\n3. c|\n4. d', '1. a\n   1. ^b\n   2. c|\n4. d'],
  [
    'leaves an item that the selection only reaches the start of',
    '- a\n- ^b\n|- c',
    '- a\n  - ^b\n|- c',
  ],
  ['cannot indent the first item', '- a|\n- b', 'nothing'],
  ['cannot indent text outside a list', 'a|', 'nothing'],
]);

check(outdent, [
  ['outdents a nested item', '- a\n  - b|', '- a\n- b|'],
  ['takes the marker of the outer list', '1. a\n   - b|', '1. a\n2. b|'],
  [
    'takes nested items along when the number grows',
    '9. a\n   - b|\n     - c',
    '9. a\n10. b|\n    - c',
  ],
  ['keeps later items in a list', '1. a\n   1. b|\n   2. c', '1. a\n2. b|\n   1. c'],
  ['outdents inside a quote', '> - a\n>   - b|', '> - a\n> - b|'],
  ['outdents each selected item once', '- a\n  - ^b\n  - c|', '- a\n- ^b\n- c|'],
  ['cannot outdent the outermost list', '- a|', 'nothing'],
  ['cannot outdent an item that shares a line with its parent', '- - a|', 'nothing'],
]);

test('indenting and outdenting keep the items that the mail shows', () => {
  const items = (source: string) => renderEmail(parse(source)).match(/<li/g)!.length;
  const source = '1. a\n2. b\n   1. c\n   2. d\n      - e\n3. f\n\n   g\n4. h';
  for (const command of [indent, outdent])
    for (let offset = 0; offset <= source.length; offset++) {
      const edit = command(parse(source), { anchor: offset, head: offset });
      if (!edit) continue;
      const result = source.slice(0, edit.from) + edit.text + source.slice(edit.to);
      assert.equal(items(result), 7, JSON.stringify(result));
    }
});

check(bold, [
  ['wraps the selection in bold', 'a ^word| b', 'a **^word|** b'],
  ['keeps the direction of the selection', 'a |word^ b', 'a **|word^** b'],
  ['leaves spaces at the ends outside', 'a^ word |b', 'a **^word|** b'],
  ['removes bold from its text', 'a **^word|** b', 'a ^word| b'],
  ['removes bold selected with its markers', 'a ^**word**| b', 'a ^word| b'],
  ['removes underscore bold', '__^word|__', '^word|'],
  ['removes bold around italic', '***^word|***', '*^word|*'],
  ['joins the bold parts of the selection', '^one **two** three|', '**^one two three|**'],
  ['extends bold that is partly selected', '**one ^two** three|', '**^one two three|**'],
  ['keeps bold on one of its words', '**one ^two|**', 'nothing'],
  [
    'wraps the text of a link',
    '[^text|](https://example.com)',
    '[**^text|**](https://example.com)',
  ],
  [
    'wraps a partly selected link whole',
    '[one ^two](https://example.com) three|',
    '**^[one two](https://example.com) three|**',
  ],
  ['wraps code instead of changing it', 'a `co^de|`', 'a **^`code`|**'],
  ['wraps each paragraph', '^one\n\ntwo|', '**^one**\n\n**two|**'],
  ['wraps each list item after its marker', '^- one\n- two|', '- **^one**\n- **two|**'],
  ['removes bold from several items', '- **^one**\n- **two|**', '- ^one\n- two|'],
  ['wraps a heading after its marker', '^# one|', '# **^one|**'],
  ['wraps quoted lines after the first marker', '^> one\n> two|', '> **^one\n> two|**'],
  ['does nothing where Markdown would show the markers', 'word^.|', 'nothing'],
  ['leaves code blocks alone', '```\n^x|\n```', 'nothing'],
  ['starts bold at the cursor', 'a |', 'a **|**'],
  ['takes back empty bold', 'a **|**', 'a |'],
]);

check(italic, [
  ['wraps the selection in italics', '^word|', '*^word|*'],
  ['removes italics', '*^word|*', '^word|'],
  ['removes underscore italics', '_^word|_', '^word|'],
  ['adds italics inside bold', '**^word|**', '***^word|***'],
  ['removes italics around bold', '***^word|***', '**^word|**'],
  ['starts italics inside empty bold', '**|**', '***|***'],
  ['takes back empty italics', '*|*', '|'],
]);

check(link, [
  ['makes a link and asks for its address', 'a ^word| b', 'a [word](|) b'],
  ['keeps formatting inside the link', '^a **b**|', '[a **b**](|)'],
  ['starts an empty link', 'a |', 'a [](|)'],
  ['does not put a link in a link', '[^word|](https://example.com)', 'nothing'],
  ['does not link across paragraphs', '^one\n\ntwo|', 'nothing'],
  ['links code as a whole', '`^word|`', '[`word`](|)'],
]);

test('bold and italics are what the mail shows', () => {
  const source = 'One **two** *three* `four` [five](https://example.com) ~~six~~ seven.';
  const visible = (text: string) => renderEmail(parse(text)).replace(/<[^>]*>/g, '');
  for (const command of [bold, italic])
    for (let from = 0; from < source.length; from++)
      for (let to = from + 1; to <= source.length; to++) {
        const edit = command(parse(source), { anchor: from, head: to });
        if (!edit) continue;
        const result = source.slice(0, edit.from) + edit.text + source.slice(edit.to);
        assert.equal(visible(result), visible(source), `${from}-${to} ${result}`);
      }
});

test('bold wraps each selected table cell', () => {
  const source = '| a | b |\n| - | - |\n| c | d |';
  const edit = bold(parse(source), { anchor: 0, head: source.length })!;
  const result = source.slice(0, edit.from) + edit.text + source.slice(edit.to);
  assert.equal(result, '| **a** | **b** |\n| - | - |\n| **c** | **d** |');
});
