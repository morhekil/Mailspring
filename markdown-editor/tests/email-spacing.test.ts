import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderEmail } from '../email.ts';
import { parse } from '../parser.ts';

/** The email as text: `_` for an empty line, and brackets around quotes and list items. */
function outline(source: string): string {
  return renderEmail(parse(source))
    .replaceAll(/<div[^>]*><br><\/div>/g, '_')
    .replaceAll(/<blockquote[^>]*>/g, '[')
    .replaceAll('</blockquote>', ']')
    .replaceAll(/<li>/g, '(')
    .replaceAll('</li>', ')')
    .replaceAll('<br>', '/')
    .replaceAll(/<[^>]*>|\s/g, '');
}

function spaces(name: string, drafts: Record<string, string>) {
  test(name, () => {
    for (const [source, expected] of Object.entries(drafts))
      assert.equal(outline(source), expected, JSON.stringify(source));
  });
}

test('empty lines have a line break for their height, and the first keeps off a table or rule', () => {
  assert.equal(
    renderEmail(parse('\n---\n\n\n\n---')),
    '<div><br></div>\n<hr>\n<div style="margin-top:1em"><br></div>\n<div><br></div>\n<hr>\n'
  );
});

test('without text, the last empty line stands where a paragraph would', () => {
  const line = '<div><br></div>\n';
  const last = '<div style="margin-top:1em"><br></div>\n';
  assert.equal(renderEmail(parse('\n')), line + last);
  assert.equal(renderEmail(parse('\n\n')), line + line + last);
  for (const [source, lines] of [
    ['> ', last],
    ['> \n> ', line + last],
  ])
    assert.match(
      renderEmail(parse(source)),
      new RegExp(`^<blockquote[^>]*>\n${lines}</blockquote>\n$`)
    );
});

spaces('one blank line between blocks adds nothing', {
  'a\n\nb': 'ab',
  'a\r\n\r\nb': 'ab',
  'a\n \t\nb': 'ab',
  '# a\n\n---\n\n> b\n\n- c\n\nd': 'a[b](c)d',
  '> a\n>\n> > b\n>\n> c': '[a[b]c]',
  '- a\n\n- b\n\n  c': '(a)(bc)',
});

spaces('every further blank line between blocks shows', {
  'a\n\n\nb': 'a_b',
  'a\n\n\n\n\n\nb': 'a____b',
  'a\r\n\r\n\r\nb': 'a_b',
  'a\n \n\t\nb': 'a_b',
  '# a\n\n\n---\n\n\n|b|\n|-|\n\n\nc': 'a__b_c',
  '```\na\n```\n\n\n    b\n\n\nc': 'a_b_c',
  '- a\n\n\nb\n\n\n- c': '(a)_b_(c)',
});

spaces('every blank line at the start shows', {
  '\na': '_a',
  '\n\n\na': '___a',
  ' \n\n- a': '__(a)',
});

spaces('every blank line at the end shows', {
  'a\n': 'a_',
  'a\r\n': 'a_',
  'a\n  ': 'a_',
  'a\n\n': 'a__',
  'a\n\n\n': 'a___',
  '- a\n\n': '(a)__',
  '```\na\n```\n': 'a_',
  '```\na\n\n\n': 'a',
});

spaces('a draft with only blank lines keeps them, and an empty one sends nothing', {
  '': '',
  '\n': '__',
  ' \n\t\n': '___',
});

spaces('quotes keep the blank lines in them', {
  '> a\n> \n> \n> b': '[a_b]',
  '> a\n>\n>\n>\n> b': '[a__b]',
  '> > a\n>\n> b': '[[a]b]',
  '> > a\n>\n>\n> b': '[[a]_b]',
  '> > a\n> >\n> >\n> > b\n>\n> c': '[[a_b]c]',
  '>\n> a': '[_a]',
  '> \n> \n> a': '[__a]',
  '> a\n\n\nb': '[a]_b',
  '> ': '[_]',
});

spaces('every blank line at the end of a quote shows', {
  '> a\n> ': '[a_]',
  '> a\n>\n\nb': '[a_]b',
  '> a\n>\n>\n\n\nb': '[a__]_b',
  '> > a\n> >\n>\n> b': '[[a_]b]',
  '> - a\n>': '[(a)_]',
  '> a\n>\n': '[a_]_',
  '- > a\n  >\n- b': '([a_])(b)',
});

spaces('lists keep the blank lines in and between their items', {
  '- a\n\n\n- b': '(a_)(b)',
  '- a\n\n\n  b\n- c': '(a_b)(c)',
  '- a\n  - b\n\n\n- c': '(a(b)_)(c)',
  '> - a\n>\n>\n> - b': '[(a_)(b)]',
  '- > a\n  >\n  >\n  > b': '([a_b])',
  '-\n  a\n-\n- b': '(a)()(b)',
  '-\n\n\n- a': '(/_)(a)',
});
