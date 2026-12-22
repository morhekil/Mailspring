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

test('blocks have no margins, so that only blank lines separate them', () => {
  const line = '<div><br></div>\n';
  assert.equal(
    renderEmail(parse('\n# a\n\nb\n\n\n- c')),
    `${line}<h1 style="margin:0">a</h1>\n${line}<p style="margin:0">b</p>\n${line}${line}` +
      '<ul style="margin:0">\n<li>c</li>\n</ul>\n'
  );
});

spaces('blocks without a blank line between them stay together', {
  '# a\nb\n- c\n\t- d\n> e\n***\nf': 'ab(c(d))[e]f',
});

spaces('every blank line between blocks shows', {
  'a\n\nb': 'a_b',
  'a\r\n\r\nb': 'a_b',
  'a\n \t\nb': 'a_b',
  '# a\n\n---\n\n> b\n\n- c\n\nd': 'a__[b]_(c)_d',
  '> a\n>\n> > b\n>\n> c': '[a_[b]_c]',
  '- a\n\n- b\n\n  c': '(a_)(b_c)',
  'a\n\n\nb': 'a__b',
  'a\n\n\n\n\n\nb': 'a_____b',
  'a\r\n\r\n\r\nb': 'a__b',
  'a\n \n\t\nb': 'a__b',
  '# a\n\n\n---\n\n\n|b|\n|-|\n\n\nc': 'a____b__c',
  '```\na\n```\n\n\n    b\n\n\nc': 'a__b__c',
  '- a\n\n\nb\n\n\n- c': '(a)__b__(c)',
});

spaces('a link definition takes the blank line above it along', {
  'a\n\n[b]: http://e.com': 'a',
  'a\n\n[b]: http://e.com\n\nc': 'a_c',
  'a\n\n\n[b]: http://e.com\n[c]: http://e.com\n': 'a__',
  '[b]: http://e.com': '',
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
});

test('an unclosed code block keeps the empty line it ends in', () => {
  const code = (source: string) =>
    renderEmail(parse(source)).match(/<code>([^]*)<\/code><\/pre>\n(?!<div><br><\/div>\n$)/)?.[1];
  // A line ending at the end of `pre` only ends its line, so it takes one more to show the next.
  assert.equal(code('```\na'), 'a');
  assert.equal(code('```\na\n'), 'a\n\n');
  assert.equal(code('```\na\n\n'), 'a\n\n\n');
  assert.equal(code('```\r\na\r\n'), 'a\n\n');
  assert.equal(code('```'), '');
  assert.equal(code('```\n'), '\n');
  assert.equal(code('> ```\n> a\n> '), 'a\n\n');
  assert.equal(code('> ```\n> a\n\nb'), 'a\n');
  assert.equal(code('```\na\n```\n\nb'), 'a\n');
});

spaces('a draft with only blank lines keeps them, and an empty one sends nothing', {
  '': '',
  '\n': '__',
  ' \n\t\n': '___',
});

spaces('quotes keep the blank lines in them', {
  '> a\n> \n> \n> b': '[a__b]',
  '> a\n>\n>\n>\n> b': '[a___b]',
  '> > a\n>\n> b': '[[a]_b]',
  '> > a\n>\n>\n> b': '[[a]__b]',
  '> > a\n> >\n> >\n> > b\n>\n> c': '[[a__b]_c]',
  '>\n> a': '[_a]',
  '> \n> \n> a': '[__a]',
  '> a\n\n\nb': '[a]__b',
  '> ': '[_]',
});

spaces('a line without the markers of the quote above is outside it', {
  '> a\nb': '[a]b',
  '> > a\n> b\n> > c\nd': '[[a]b[c]]d',
  '- > a\n  b': '([a]b)',
  '- > a\nb': '([a])b',
  '> - a\n> b\nc': '[(a)b]c',
  '> - a\n>   - b\n>   c\n> d': '[(a(b)c)d]',
});

spaces('a line without the indentation of the list item above is below the list', {
  '- a\nb': '(a)b',
  '- a\n  b\nc': '(a/b)c',
  '- a\n  - b\n  c\nd': '(a(b)c)d',
  '- a\n  - b\nc': '(a(b))c',
  '- a\nb\n- c': '(a)b(c)',
  '- a\n\n  b\nc': '(a_b)c',
  '- ```\n  a\nb': '(a)b',
});

spaces('every blank line at the end of a quote shows', {
  '> a\n> ': '[a_]',
  '> a\n>\n\nb': '[a_]_b',
  '> a\n>\n>\n\n\nb': '[a__]__b',
  '> > a\n> >\n>\n> b': '[[a_]_b]',
  '> - a\n>': '[(a)_]',
  '> a\n>\n': '[a_]_',
  '- > a\n  >\n- b': '([a_])(b)',
});

spaces('lists keep the blank lines in and between their items', {
  '- a\n\n\n- b': '(a__)(b)',
  '- a\n\n\n  b\n- c': '(a__b)(c)',
  '- a\n  - b\n\n\n- c': '(a(b)__)(c)',
  '> - a\n>\n>\n> - b': '[(a__)(b)]',
  '- > a\n  >\n  >\n  > b': '([a__b])',
  '-\n  a\n-\n- b': '(a)()(b)',
  '-\n\n\n- a': '(/__)(a)',
});
