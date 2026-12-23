import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderEmail } from '../email.ts';
import * as email from '../email.ts';
import { parse } from '../parser.ts';

const p = '<p style="margin:0">';
const emptyLine = '<div><br></div>\n';

function sends(name: string, fixtures: Record<string, string>) {
  test(name, () => {
    for (const [source, expected] of Object.entries(fixtures)) {
      assert.equal(renderEmail(parse(source)), expected, JSON.stringify(source));
    }
  });
}

test('renders unchanged prose once and refreshes links and terminal code on each edit', () => {
  const render = email.createEmailRenderer();
  const prose = '**An ordinary paragraph**';
  const previous = parse(
    `${prose}\n\n[Read][doc]\n\n[doc]: https://example.test/old\n\n~~~\ncode\n`
  );
  assert.equal(render(previous), renderEmail(previous));

  const next = parse(
    `New heading\n===\n\n${prose}\n\n[Read][doc]\n\n[doc]: https://example.test/new\n\n~~~\ncode`
  );
  const expected = renderEmail(next);
  const paragraph = next.children.find((node) => next.source.slice(node.from, node.to) === prose);
  assert.ok(paragraph && 'children' in paragraph);
  const children = paragraph.children;
  let reads = 0;
  Object.defineProperty(paragraph, 'children', {
    get: () => {
      reads++;
      return children;
    },
  });

  assert.equal(render(next), expected);
  assert.equal(reads, 0);
  assert.match(expected, /href="https:\/\/example.test\/new"/);
});

sends('nothing for an empty draft', { '': '' });

sends('paragraphs with a line break at every line ending', {
  'one\ntwo  \r\n\r\n  three': `${p}one<br>\ntwo</p>\n${emptyLine}${p}three</p>\n`,
});

sends('bold, italic and links', {
  '**a *b*** [**c**](http://e.com/?a=1&b="2" "say \\"hi\\"") [d](mailto:a@example.com)':
    `${p}<strong>a <em>b</em></strong> ` +
    '<a href="http://e.com/?a=1&amp;b=%222%22" title="say &quot;hi&quot;"><strong>c</strong></a> ' +
    '<a href="mailto:a@example.com">d</a></p>\n',
});

sends('HTML and blocked links as text', {
  '<img src=x onerror="a"> & [a](javascript:x)': `${p}&lt;img src=x onerror=&quot;a&quot;&gt; &amp; [a](javascript:x)</p>\n`,
});

sends('strikethrough', { '~~a~~ ~b~': `${p}<s>a</s> ~b~</p>\n` });

sends('inline code', {
  '`a <b>\nc` ``d`` e': `${p}<code>a &lt;b&gt; c</code> <code>d</code> e</p>\n`,
});

sends('escaped characters without the backslash', {
  '\\*a\\* \\<b \\c': `${p}*a* &lt;b \\c</p>\n`,
});

sends('hard breaks', { 'a\\\nb  \n c \nd\\': `${p}a<br>\nb<br>\nc<br>\nd\\</p>\n` });

sends('autolinks as typed', {
  '<https://e.com/é?a&b> <a@b.c>':
    `${p}<a href="https://e.com/%C3%A9?a&amp;b">https://e.com/é?a&amp;b</a> ` +
    '<a href="mailto:a@b.c">a@b.c</a></p>\n',
});

sends('decoded character references', {
  '&lt;b&gt; &copy; &nope;': `${p}&lt;b&gt; © &amp;nope;</p>\n`,
});

sends('headings of every level', {
  '# a\n## b\n### c\n#### d\n##### e\n###### *f* #':
    '<h1 style="margin:0">a</h1>\n<h2 style="margin:0">b</h2>\n' +
    '<h3 style="margin:0">c</h3>\n<h4 style="margin:0">d</h4>\n' +
    '<h5 style="margin:0">e</h5>\n<h6 style="margin:0"><em>f</em></h6>\n',
});

sends('horizontal rules', { 'a\n***\nb': `${p}a</p>\n<hr>\n${p}b</p>\n` });

sends('fenced code', {
  '```js x\n<b>\n\n  *a*\n```\n~~~\r\na\r\n~~~':
    '<pre style="margin:0;white-space:pre-wrap"><code class="language-js">&lt;b&gt;\n\n  *a*\n' +
    '</code></pre>\n<pre style="margin:0;white-space:pre-wrap"><code>a\n</code></pre>\n',
});

const quote = '<blockquote style="margin:0;padding:0 0 0 1em;border-left:2px solid #ccc">';

sends('nested quotes', {
  '> a\n>> b\n\nc': `${quote}\n${p}a</p>\n${quote}\n${p}b</p>\n</blockquote>\n</blockquote>\n${emptyLine}${p}c</p>\n`,
  '> > a\n> b\nc': `${quote}\n${quote}\n${p}a</p>\n</blockquote>\n${p}b</p>\n</blockquote>\n${p}c</p>\n`,
});

sends('lists that number and nest their items', {
  '3. a\n   - b\n9. c':
    '<ol start="3" style="margin:0">\n<li>a\n<ul style="margin:0">\n<li>b</li>\n</ul>\n</li>\n' +
    '<li>c</li>\n</ol>\n',
  '- a\n\n  b\n-': `<ul style="margin:0">\n<li>\n${p}a</p>\n${emptyLine}${p}b</p>\n</li>\n<li></li>\n</ul>\n`,
  '- a\n  # b\n  c': '<ul style="margin:0">\n<li>a\n<h1 style="margin:0">b</h1>\nc</li>\n</ul>\n',
});

const orderedItem = (number: number, text: string) =>
  `<ol${number === 1 ? '' : ` start="${number}"`} style="margin:0">\n<li>${text}</li>\n</ol>\n`;

sends('resumes the numbering after unindented text', {
  '1. First item that wraps\nonto this line.\n2. Second item.':
    orderedItem(1, 'First item that wraps') +
    `${p}onto this line.</p>\n` +
    orderedItem(2, 'Second item.'),
  '> 9) a\n> 9) b\n> c\n> d\n> 11) e':
    `${quote}\n<ol start="9" style="margin:0">\n<li>a</li>\n<li>b</li>\n</ol>\n` +
    `${p}c<br>\nd</p>\n${orderedItem(11, 'e')}</blockquote>\n`,
});

sends('keeps ordinary numbers in paragraphs', {
  'The answer is\n14. is the number': `${p}The answer is<br>\n14. is the number</p>\n`,
  '1. a\nb\n14. c': orderedItem(1, 'a') + `${p}b<br>\n14. c</p>\n`,
  '1. a\nb\n2) c': orderedItem(1, 'a') + `${p}b<br>\n2) c</p>\n`,
  '1. a\n\nb\n2. c': orderedItem(1, 'a') + `${emptyLine}${p}b<br>\n2. c</p>\n`,
  '1. a\nb\n2.': orderedItem(1, 'a') + `${p}b<br>\n2.</p>\n`,
  '> 1. a\nb\n2. c': `${quote}\n${orderedItem(1, 'a')}</blockquote>\n${p}b<br>\n2. c</p>\n`,
});

sends('indented code', {
  '    <a>\n\n     b\n\nc': `<pre style="margin:0;white-space:pre-wrap"><code>&lt;a&gt;\n\n b\n</code></pre>\n${emptyLine}${p}c</p>\n`,
});

sends('underlined headings', { 'a\nb\n--': '<h2 style="margin:0">a<br>\nb</h2>\n' });

sends('tables with aligned columns', {
  '|a|b|\n|-|:-:|\n|<c>|\n|d|e|f|':
    '<table>\n<thead>\n<tr>\n<th>a</th>\n<th style="text-align:center">b</th>\n</tr>\n</thead>\n' +
    '<tbody>\n<tr>\n<td>&lt;c&gt;</td>\n<td style="text-align:center"></td>\n</tr>\n' +
    '<tr>\n<td>d</td>\n<td style="text-align:center">e</td>\n</tr>\n</tbody>\n</table>\n',
  'a|b\n-|-': '<table>\n<thead>\n<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n</thead>\n</table>\n',
});

sends('reference links without their definitions', {
  '[a][r]\n\n[r]: http://e.com (t)': `${p}<a href="http://e.com" title="t">a</a></p>\n`,
  '- [a]: http://e.com': '<ul style="margin:0">\n<li></li>\n</ul>\n',
});
