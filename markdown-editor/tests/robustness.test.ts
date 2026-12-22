import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderEmail } from '../email.ts';
import { parse } from '../parser.ts';
import { assertLossless } from './outline.ts';

const samples = [
  '**a _b_** ~~c~~ `` d` `` \\* 👩‍👧 e\u0301 &amp; <http://e.com> ![i](j)',
  '[a *b*](http://e.com/(x) "t\\"") [c][d] [d]\r\n\r\n[d]: <mailto:a@b.c>\r\n  \'t\'\r\n',
  '# a #\n\nb  \nc\\\nd\n===\n\n***\n',
  '> - a\n>\n>   1. b\nc\n>\n> \t\tcode\n> \n>\t\tmore\n',
  '```js\na\n\n  b\n```\n\n\tc\n\n    d\n~~~\ne\n',
  'x\n| a | b\\|`\\|` |\n|:-:|--|\n| c |\n|d|e|f| \n\n',
  '- a\n- \n\n  b\n10) c\n     d\n* * *\n+ [ ] e',
];

test('keeps every prefix and every deletion lossless', () => {
  for (const sample of samples) {
    for (let index = 0; index <= sample.length; index++) {
      assertLossless(parse(sample.slice(0, index)));
      assertLossless(parse(sample.slice(0, index) + sample.slice(index + 1)));
    }
  }
});

test('keeps every combination of syntax fragments lossless', () => {
  const fragments = samples.join('').match(/\s+|\w+|[^\s\w]+/g)!;
  // A fixed generator keeps failures reproducible.
  let seed = 1;
  const next = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
  for (let count = 0; count < 5000; count++) {
    const source = Array.from({ length: 1 + next(12) }, () => fragments[next(fragments.length)]);
    assertLossless(parse(source.join('')));
  }
});

const size = 150_000;
const fill = (pattern: string) => pattern.repeat(Math.ceil(size / pattern.length));

const hostile: Record<string, string> = {
  'nested quotes': fill('>'),
  'nested lists': `${fill('- ')}a`,
  'nested emphasis': `${'*a **b '.repeat(20_000)}${' c** d*'.repeat(20_000)}`,
  'nested emphasis without text': `${'*_'.repeat(35_000)}a${'_*'.repeat(35_000)}`,
  'unclosed emphasis': fill('*a _b ~~c '),
  'unmatched closers': fill('a* b_ c~~ '),
  'open brackets': fill('['),
  'closed brackets': `${'['.repeat(size / 2)}a${']'.repeat(size / 2)}`,
  'unclosed links': fill('[a](b'),
  'blocked links': fill('[a](b) '),
  'unclosed titles': fill('[a](http://e.com "'),
  'backtick runs': Array.from({ length: 540 }, (_, width) => '`'.repeat(width + 1)).join(' '),
  'spaces inside a line': `a${fill(' ')}b`,
  'blank lines in code': `    a\n${fill('\n')}    b`,
  'one long table row': `|a|\n|-|\n${fill('\\|')}|`,
  'wide table with short rows': `${'|a'.repeat(9_000)}\n${'|-'.repeat(9_000)}\n${'b\n'.repeat(40_000)}`,
  definitions: fill('[a]: http://e.com\n'),
  'definition without an end': `[a${fill('\\]')}`,
  'long target used often': `[a]: http://e.com/${'x'.repeat(75_000)}\n\n${'[a] '.repeat(18_000)}`,
};

for (const [name, source] of Object.entries(hostile)) {
  test(`stays responsive with ${name}`, () => {
    const start = performance.now();
    const document = parse(source);
    const html = renderEmail(document);
    const elapsed = performance.now() - start;
    assertLossless(document);
    assert.ok(elapsed < 1000, `took ${elapsed.toFixed()} ms`);
    assert.ok(html.length < 60 * size, `rendered ${html.length} characters`);
  });
}

test('runs without browser or application globals', () => {
  for (const name of ['window', 'document', 'AppEnv']) assert.ok(!(name in globalThis), name);
  assert.equal(renderEmail(parse('*a*')), '<p style="margin:1em 0"><em>a</em></p>\n');
});
