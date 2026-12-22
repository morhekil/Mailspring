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
  const visible = (node: LayoutNode): string => {
    if (isText(node)) return node.text;
    const on = node.reveal && isRevealed(node.reveal, { ranges, focused, readOnly });
    const classes = node.className.split(' ');
    if (classes.includes('md-hidden')) return '';
    if (classes.includes('md-syntax') && !on) return '';
    if (classes.includes('md-bullet'))
      return on ? '' : /item (\d+)/.exec(node.style!)![1].replace(/^0$/, '•') + ' ';
    if (node.tag === 'br') return '';
    const inner = node.children.map(visible).join('');
    if (node.tag === 'table' && !on) return `(table)`;
    if (classes.includes('md-rule') && !on) return '(rule)';
    return inner;
  };
  return layout(parse(source)).map(visible).join('\n');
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
