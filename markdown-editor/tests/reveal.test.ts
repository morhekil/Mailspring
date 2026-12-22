import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isText, layout, type LayoutNode } from '../layout.ts';
import { parse } from '../parser.ts';
import { isRevealed, type Range } from '../reveal.ts';

interface View {
  focused?: boolean;
  readOnly?: boolean;
}

/**
 * What a reader sees. The input marks cursors with `|` and one range with `^` and `|`.
 * Drawn list markers appear as `•` or their number, and a drawn table or rule as `(table)`, `(rule)`.
 */
function shown(marked: string, { focused = true, readOnly = false }: View = {}): string {
  const ranges: Range[] = [];
  let source = '';
  let open: number | null = null;
  for (const character of marked) {
    if (character === '^') open = source.length;
    else if (character !== '|') source += character;
    else {
      ranges.push({ from: open ?? source.length, to: source.length });
      open = null;
    }
  }
  const visible = (node: LayoutNode, ordered = false): string => {
    if (isText(node)) return node.text;
    const on = node.reveal && isRevealed(node.reveal, { ranges, focused, readOnly });
    const classes = node.className.split(' ');
    if (classes.includes('md-hidden')) return '';
    if (classes.includes('md-syntax') && !on) return '';
    if (classes.includes('md-bullet'))
      return on ? '' : ordered ? `${/item (\d+)/.exec(node.style!)![1]}. ` : '• ';
    if (node.tag === 'br') return '';
    const isList = node.tag === 'ol' || node.tag === 'ul';
    const inner = node.children
      .map((child) => visible(child, isList ? node.tag === 'ol' : ordered))
      .filter((text) => text || !isList)
      .join(isList ? '\n' : '');
    if (node.tag === 'table' && !on) return `(table)`;
    if (classes.includes('md-rule') && !on) return '(rule)';
    return inner;
  };
  return layout(parse(source))
    .map((block) => visible(block))
    .join('\n');
}

test('T3.1 markers stay hidden while the cursor is outside the element', () => {
  assert.equal(shown('a| **bold** b'), 'a bold b');
});

test('T3.2 the cursor inside an element reveals its markers and no others', () => {
  assert.equal(shown('**bo|ld** and *it*'), '**bold** and it');
});

test('T3.3 the edges of an element count as inside, one character further does not', () => {
  assert.equal(shown('a |**bold** b'), 'a **bold** b');
  assert.equal(shown('a **bold**| b'), 'a **bold** b');
  assert.equal(shown('a| **bold** b'), 'a bold b');
  assert.equal(shown('a **bold** |b'), 'a bold b');
});

test('T3.4 only the touched one of two elements on a line is revealed', () => {
  assert.equal(shown('**one** and **t|wo**'), 'one and **two**');
});

test('T3.5 nested elements are revealed independently', () => {
  assert.equal(shown('**bold *it|alic* more**'), '**bold *italic* more**');
  assert.equal(shown('**bo|ld *italic* more**'), '**bold italic more**');
});

test('T3.6 a range reveals every element it overlaps and no other', () => {
  assert.equal(shown('**a** ^*b* ~~c~~ `d`| **e**'), 'a *b* ~~c~~ `d` e');
});

test('T3.7 each of several cursors reveals its element', () => {
  assert.equal(shown('**|a** *b* `c|`'), '**a** b `c`');
});

test('T3.8 and T3.18 nothing is revealed without focus or while read-only', () => {
  const marked = '^# a\n\n**b**\n\n- [c](https://x.example)\n\n> d|';
  assert.equal(shown(marked, { focused: false }), 'a\n\nb\n\n• c\n\nd');
  assert.equal(shown(marked, { readOnly: true }), 'a\n\nb\n\n• c\n\nd');
});

test('T3.9 italic, strikethrough and code follow the same rules as bold', () => {
  for (const marker of ['*', '_', '~~', '`']) {
    const element = `${marker}x${marker}`;
    assert.equal(shown(`a| ${element} b`), 'a x b', marker);
    assert.equal(shown(`a |${element} b`), `a ${element} b`, marker);
    assert.equal(shown(`a ${element}| b`), `a ${element} b`, marker);
    assert.equal(shown(`a ${element} |b`), 'a x b', marker);
  }
});

test('T3.10 a touched link shows its whole source', () => {
  assert.equal(shown('a| [label](https://x.example "t") b'), 'a label b');
  assert.equal(shown('a [la|bel](https://x.example "t") b'), 'a [label](https://x.example "t") b');
});

test('T3.11 autolinks and references hide their syntax, definitions never do', () => {
  const definition = '[ref]: https://x.example';
  assert.equal(
    shown(`|\n<https://a.example>\n\n${definition}`),
    `\nhttps://a.example\n\n${definition}`
  );
  assert.equal(shown('<https://a|.example>'), '<https://a.example>');
  assert.equal(shown(`|a [label][ref]\n\n${definition}`), `a label\n\n${definition}`);
  assert.equal(shown(`a [lab|el][ref]\n\n${definition}`), `a [label][ref]\n\n${definition}`);
});

test('T3.16 the backslash of an escape is hidden until touched and never starts emphasis', () => {
  assert.equal(shown('|a \\*b\\* c'), 'a *b* c');
  assert.equal(shown('a \\|*b\\* c'), 'a \\*b* c');
});

test('T3.17 unfinished syntax is plain text', () => {
  assert.equal(shown('|a **text'), 'a **text');
  assert.equal(shown('|a [text](https://x.example'), 'a [text](https://x.example');
});

test('a link without a label is always shown, so it cannot get lost', () => {
  assert.equal(shown('|a [](https://x.example) b'), 'a [](https://x.example) b');
});

test('a hard break shows its backslash only while the cursor is at it', () => {
  assert.equal(shown('|a\\\nb'), 'a\nb');
  assert.equal(shown('a|\\\nb'), 'a\\\nb');
  assert.equal(shown('a\\\n|b'), 'a\nb');
});
