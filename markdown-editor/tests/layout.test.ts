import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isText, layout, relayout, type LayoutElement, type LayoutNode } from '../layout.ts';
import { parse } from '../parser.ts';

/** A layout with absolute offsets, whether or not its block has moved. */
function plain(node: LayoutNode, by: number): unknown {
  if (isText(node)) return [node.text, node.from + by];
  const { tag, className, style, from, reveal, children } = node;
  const revealed = reveal && [reveal.from + by, reveal.to + by, reveal.cursorOnly];
  return [tag, className, style, from + by, revealed, children.map((child) => plain(child, by))];
}

function absolute(block: LayoutElement): unknown {
  const by = block.moved ?? 0;
  return plain({ ...block, from: block.from - by }, by);
}

/** Repeatable random numbers from 0 up to `limit`: https://en.wikipedia.org/wiki/Lehmer_random_number_generator */
function generator(seed: number) {
  return (limit: number) => (seed = (seed * 48271) % 0x7fffffff) % limit;
}

test('a layout that reuses blocks equals a new one after any edit', () => {
  const parts =
    'a|b c| |**|*|~~|`|[r]|[x](http://u.v)|[r]: http://a.b\n|\\*|\n|\n|\n\n|- |2. |  |    |> |# |---\n|\r\n|```\n|\t'
      .split('|')
      .concat('| a | b |\n|---|---|\n', '|');
  const random = generator(1);
  const part = () => parts[random(parts.length)];
  for (let round = 0; round < 1500; round++) {
    let document = parse(Array.from({ length: random(40) }, part).join(''));
    let blocks = layout(document);
    for (let edit = 0; edit < 12; edit++) {
      const { source } = document;
      const from = random(source.length + 1);
      const to = Math.min(source.length, from + (random(2) ? 0 : random(12)));
      const next = parse(source.slice(0, from) + (random(4) ? part() : '') + source.slice(to));
      blocks = relayout(next, { document, blocks });
      assert.deepEqual(
        blocks.map(absolute),
        layout(next).map(absolute),
        JSON.stringify([source, next.source])
      );
      document = next;
    }
  }
});

test('typing keeps the blocks that did not change', () => {
  const document = parse('# One\n\ntwo\n\nthree\n\nfour\n');
  const blocks = layout(document);
  const next = relayout(parse('# One\n\ntwo!\n\nthree\n\nfour\n'), {
    document,
    blocks: [...blocks],
  });
  assert.equal(next[0], blocks[0]);
  assert.equal(next.at(-2), blocks.at(-2));
});
