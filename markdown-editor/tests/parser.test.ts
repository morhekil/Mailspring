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

parses('nests bold and italic', {
  '**a** __b__ *c* _d_':
    'paragraph[strong[<**> "a" <**>] " " strong[<__> "b" <__>] " " ' +
    'emphasis[<*> "c" <*>] " " emphasis[<_> "d" <_>]]',
  '*a **b** c* **d *e* f**':
    'paragraph[emphasis[<*> "a " strong[<**> "b" <**>] " c" <*>] " " ' +
    'strong[<**> "d " emphasis[<*> "e" <*>] " f" <**>]]',
  '***a***': 'paragraph[emphasis[<*> strong[<**> "a" <**>] <*>]]',
  'a_b_c a*b*c': 'paragraph["a_b_c a" emphasis[<*> "b" <*>] "c"]',
  '**a\n  b**': 'paragraph[strong[<**> "a" softBreak"\\n" indent"  " "b" <**>]]',
});

parses('leaves unfinished bold and italic as text', {
  '**text': 'paragraph["**text"]',
  'text** ** a ** b*': 'paragraph["text** ** a ** b*"]',
  '**a*': 'paragraph["*" emphasis[<*> "a" <*>]]',
  '*a **b*': 'paragraph["*a *" emphasis[<*> "b" <*>]]',
});
