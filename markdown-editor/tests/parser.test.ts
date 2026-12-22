import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outline } from './outline.ts';

function parses(name: string, fixtures: Record<string, string>) {
  test(name, () => {
    for (const [source, expected] of Object.entries(fixtures)) {
      assert.equal(outline(source), expected, JSON.stringify(source));
    }
  });
}

parses('keeps every character of paragraphs and blank lines', {
  '': '',
  one: 'paragraph["one"]',
  'one\ntwo\n': 'paragraph["one" softBreak"\\n" "two"] newline"\\n"',
  '\n \t\none  \r\n\r\n\r\n  two 👩‍👧 e\u0301 ':
    'blank"\\n" blank" \\t\\n" paragraph["one" space"  "] newline"\\r\\n" ' +
    'blank"\\r\\n" blank"\\r\\n" indent"  " paragraph["two 👩‍👧 e\u0301" space" "]',
});
