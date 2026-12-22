import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiedRange } from '../clipboard.ts';
import { parse } from '../parser.ts';

/** What copying puts on the clipboard, with the selection given from `^` to `|` in source text. */
function copied(marked: string): string {
  const from = marked.indexOf('^');
  const to = marked.indexOf('|') - 1;
  const source = marked.replace('^', '').replace('|', '');
  const range = copiedRange(parse(source), { from, to });
  return source.slice(range.from, range.to);
}

test('the whole visible text of an inline element brings its syntax', () => {
  assert.equal(copied('a **^bold text|** b'), '**bold text**');
  assert.equal(copied('a _^text|_ b'), '_text_');
  assert.equal(copied('a ~~^text|~~ b'), '~~text~~');
  assert.equal(copied('a `^code|` b'), '`code`');
  assert.equal(copied('a [^label|](https://a.test "Title") b'), '[label](https://a.test "Title")');
  assert.equal(copied('a <^https://a.test|> b'), '<https://a.test>');
  assert.equal(copied('a \\^*| b'), '\\*');
  assert.equal(copied('[^label|][ref]\n\n[ref]: https://a.test'), '[label][ref]');
});

test('nested elements bring the syntax of each one that is covered', () => {
  assert.equal(copied('**[^label|](https://a.test)**'), '**[label](https://a.test)**');
  assert.equal(copied('[**^label|**](https://a.test)'), '[**label**](https://a.test)');
  assert.equal(copied('**one _^two|_**'), '_two_');
  assert.equal(copied('**^one _two|_**'), '**one _two_**');
});

test('a partial selection is copied exactly', () => {
  assert.equal(copied('**one ^two| three**'), 'two');
  assert.equal(copied('[^la|bel](https://a.test)'), 'la');
  assert.equal(copied('o^ne **tw|o**'), 'ne **tw');
  assert.equal(copied('**bold^|**'), '');
  assert.equal(copied('**^|bold**'), '');
});

test('a selection across elements completes the ones it covers', () => {
  assert.equal(copied('^one **two|** three'), 'one **two**');
  assert.equal(copied('**^one|** two'), '**one**');
  assert.equal(copied('**^one** and [two|](https://a.test)'), '**one** and [two](https://a.test)');
});

test('a list item whose text is covered brings its marker', () => {
  const links = 'see **bold**, [one](https://a.test) and [two|](https://b.test)';
  assert.equal(copied(`- a\n- ^${links}\n- b`), `- ${links.replace('|', '')}`);
  assert.equal(copied('1. ^one|\n2. two'), '1. one');
  assert.equal(copied('- a\n  - ^b|'), '  - b');
  assert.equal(copied('> - ^a|'), '> - a');
  assert.equal(copied('- # ^Title| #'), '- # Title #');
  assert.equal(copied('- # ^Title|'), '- # Title');
  assert.equal(copied('- ^a\n- b|'), '- a\n- b');
  assert.equal(copied('- ^a\n|- b'), '- a\n');
  assert.equal(copied('- ^one|\n  two'), '- one');
});

test('a list item that is partly covered, or continues on another line, is copied exactly', () => {
  assert.equal(copied('- ^one| two'), 'one');
  assert.equal(copied('- one ^two|'), 'two');
  assert.equal(copied('- one\n  ^two|'), 'two');
  assert.equal(copied('- one^\n|- two'), '\n');
  assert.equal(copied('^text|\n\n- one'), 'text');
  assert.equal(copied('> ^text|'), 'text');
});

test('a heading whose text is covered brings its markers', () => {
  assert.equal(copied('a\n\n## ^Title|\n\nb'), '## Title');
  assert.equal(copied('## ^Title\n\nb|'), '## Title\n\nb');
  assert.equal(copied('^a\n\n## Title| ##'), 'a\n\n## Title ##');
  assert.equal(copied('^Title|\n===\n\nb'), 'Title\n===');
  assert.equal(copied('^a\n\nTitle|\n==='), 'a\n\nTitle\n===');
  assert.equal(copied('## **^One** two\n\nb|'), '## **One** two\n\nb');
  assert.equal(copied('> ## ^Title|'), '## Title');
});

test('part of a heading is copied exactly', () => {
  assert.equal(copied('## ^One| two'), 'One');
  assert.equal(copied('## One ^two\n\nb|'), 'two\n\nb');
  assert.equal(copied('^a\n\n## One| two'), 'a\n\n## One');
  assert.equal(copied('## **O^ne** two\n\nb|'), 'ne** two\n\nb');
  assert.equal(copied('^One|\ntwo\n---'), 'One');
});

test('syntax without text is copied exactly', () => {
  assert.equal(copied('a^ [](https://a.test)|'), ' [](https://a.test)');
  assert.equal(copied('- a\n-^ \n|- b'), ' \n');
  assert.equal(copied('- ^|a'), '');
});
