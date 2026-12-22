/**
 * Drafts compared with the frozen output of Mailspring's renderer in fixtures/current-renderer.json.
 * After changing a source here, run `node tests/freeze-current-renderer.ts`.
 */
export const sameAsCurrent: Record<string, string> = {
  'fresh mail':
    'Hi Ana,\n\nThanks for the **quick** reply. Two things before *Friday*:\n\n1. Send the draft to ' +
    '[the team](https://example.com/team?a=1&b=2 "Team page").\n2. Book the room.\n\n' +
    'The numbers are in `report.csv`.\n\nBest,\nSam',
  'long reply':
    '> Can we move the launch?\n>\n> > It was planned for May.\n>\n> - budget\n> - venue\n\n' +
    'Yes, with **one** condition:\n\n- the venue confirms\n  - in writing\n  - by Monday\n- legal agrees\n\n' +
    '## Next steps\n\n| Who | What | When |\n|:--|:-:|--:|\n| Ana | *venue* | Mon |\n| Ben | `legal` | Tue |\n\n' +
    '---\n\nMore in [the notes][n] or <https://example.com/notes>.\n\n[n]: https://example.com/n (Notes)',
  'technical mail':
    'Run this:\n\n```sh\nnpm test -- --watch\n\n  echo "<done>" && exit\n```\n\nor\n\n    make all\n    ' +
    '\n      make check\n\nThen ~~restart~~ reload. Use \\*.ts, not `*.js`.',
  'pasted text with tabs': 'a\tb  \n\n\tcode\ttab\n\nend   ',
  'Windows line endings': 'a\r\nb\r\n\r\n- c\r\n- d\r\n\r\n```\r\ne\r\n```',
  emphasis:
    '*a* _b_ **c** __d__ ***e*** *f **g** h* **i *j* k** a_b_c a*b*c **a **b** ** c** *a**b*** _a__b_',
  'unfinished emphasis': '**text and *more and _this and ~~that and `code',
  strikethrough: '~~a~~ ~b~ ~~~c ~~d **e**~~ ~~f',
  'inline code': '`a` ``b ` c`` `` ` `` ` ` `d  e` ```f`g``` \\`h`',
  links:
    '[a](http://e.com) [b](https://e.com) [c](mailto:a@b.c) [d](HTTPS://E.com) [e](<http://e.com/a b>) ' +
    "[f](http://e.com 't') [g](http://e.com/(h)) [**i** `j`](http://e.com) [](http://e.com)",
  'international links':
    '[a](https://пример.рф/путь?q=é#ü) [b](https://e.com/%C3%A9%20x) [c](https://e.com/a%zz)',
  'blocked links':
    '[a](javascript:alert) [b](file:///x) [c](data:text/html,x) [d](/e) [f](g.html) [h](ftp://i)',
  'raw HTML':
    '<b>a</b> <!-- c -->\n\n<div>\n<p>d</p>\n</div>\n\n<img src=x onerror="alert(1)">\n<script>e</script>',
  'bare addresses': 'https://e.com www.e.com a@b.c',
  'task list': '- [ ] a\n- [x] b',
  'numbered headings': '# a\n## b ##\n### *c*\n#### d #e\n##### f\n###### g\n####### h\n#i\n#',
  'underlined headings': 'a\n===\n\nb *c*\n---\n\ntext\n--\n\nd\n\n===',
  'bullet lists': '- a\n- b\n\n* c\n* d\n\n+ e\n- f',
  'ordered lists': '1. a\n1. b\n1. c\n\n5) d\n9) e\n\ntext\n1. f\n\ntext\n2. g',
  'nested lists':
    '- a\n  - b\n    - c\n      1. d\n      2. e\n- f\n\n1. g\n   - h\n\n     i\n2. j',
  'loose lists': '- a\n\n- b\n\n  c\n- d',
  'list after a paragraph': 'text\n- a\n- b\ntext',
  'blocks in lists': '- a\n\n  > b\n\n      c\n\n  ```\n  d\n  ```\n\n  # e\n-\n- f',
  quotes: '> a\nb\n> c\n\n> d\n\n>e\n>> f\n> g\n\n> - h\n>   i\n> 1. j\n\n> ```\n> k\n> ```\nl',
  'fenced code':
    '```\na\n```\n~~~js x\nb\n~~~\n````\n```\n````\n```&amp;\n```\n   ```\n   c\n  d\n   ```',
  'unclosed fence': 'a\n\n```\nb\n\nc',
  'indented code': '    a\n\n\n      b\n\tc\n\ntext\n    d',
  rules: '---\n***\n_ _ _\n- - -\n--\n\n- a\n---',
  tables:
    '|a|b|c|d|\n|-|:-|-:|:-:|\n|1|2|3|4|\n|1|2|\n|1|2|3|4|5|\n\na | b\\|c | `d\\|e`\n--|--|--\n**f** | [g](http://e.com) | \n\n|h|\n|-|',
  'near-tables': 'a|b\n-|-|-\n\na\n-|-\n\n|a|b|\n|-|x|\n\n|a|\n\n|-|',
  escapes:
    '\\!\\"\\#\\$\\%\\&\\\'\\(\\)\\*\\+\\,\\-\\.\\/\\:\\;\\<\\=\\>\\?\\@\\[\\\\\\]\\^\\_\\`\\{\\|\\}\\~ \\a \\1 \\é',
  'character references':
    '&amp; &lt; &gt; &copy; &nbsp; &#42; &#x2A; &#0; &amp &unknown; &mdash;&hellip;',
  'reference links':
    '[a][x] [x][] [x] [X] [a][y] [y] *[x]*\n\n[x]: http://e.com "t"\n[x]: http://f.com\n\n> [z]: http://g.com\n\n[z]',
  'blocked definition': '[x]: javascript:alert\n\n[x] [a][x]',
  'hard breaks': 'a  \nb\\\nc   \n   d \ne\\\n\nf  ',
  scripts: 'שלום **עולם**\n\n你好，**世界**。 👩‍👧 *e\u0301*',
};

/** Drafts that intentionally render differently, with the reason and the new output. */
export const differentFromCurrent: Record<string, { source: string; html: string }> = {
  'images stay literal instead of an exclamation mark and a link': {
    source: '![a](https://e.com/i.png)',
    html: '<p style="margin:1em 0">![a](https://e.com/i.png)</p>\n',
  },
  'blocked links stay exactly as typed, markers in the label included': {
    source: '[**a**](file:///x) [b](/x&amp;y)',
    html: '<p style="margin:1em 0">[**a**](file:///x) [b](/x&amp;amp;y)</p>\n',
  },
  'blocked angle-bracket addresses stay exactly as typed': {
    source: '<file:*a*>',
    html: '<p style="margin:1em 0">&lt;file:*a*&gt;</p>\n',
  },
  'a link without a destination is text': {
    source: '[a]()',
    html: '<p style="margin:1em 0">[a]()</p>\n',
  },
  'links never nest': {
    source: '[a <http://e.com>](http://f.com)',
    html: '<p style="margin:1em 0">[a <a href="http://e.com">http://e.com</a>](http://f.com)</p>\n',
  },
  'an autolink shows its address as typed': {
    source: '<http://e.com/%C3%A9>',
    html: '<p style="margin:1em 0"><a href="http://e.com/%C3%A9">http://e.com/%C3%A9</a></p>\n',
  },
  'names outside HTML 4 stay literal': {
    source: '&check;',
    html: '<p style="margin:1em 0">&amp;check;</p>\n',
  },
  'code drops the indentation of continuation lines': {
    source: '`a\n   b`',
    html: '<p style="margin:1em 0"><code>a b</code></p>\n',
  },
  'a heading marker wins over a table': {
    source: '# a|b\n-|-',
    html: '<h1 style="margin:.67em 0">a|b</h1>\n<p style="margin:1em 0">-|-</p>\n',
  },
  'a list marker wins over a table': {
    source: '- a|b\n-|-',
    html: '<ul style="margin:1em 0">\n<li>a|b<br>\n-|-</li>\n</ul>\n',
  },
  'a quote marker wins over a table': {
    source: '> a|b\n-|-',
    html:
      '<blockquote style="margin:0;padding:0 0 0 1em;border-left:2px solid #ccc">\n' +
      '<p style="margin:1em 0">a|b<br>\n-|-</p>\n</blockquote>\n',
  },
  'a fence wins over a table': {
    source: '~~~ a|b\n-|-',
    html: '<pre style="margin:1em 0;white-space:pre-wrap"><code class="language-a|b">-|-</code></pre>\n',
  },
  'an indented line after a definition is text': {
    source: '[a]: http://e.com\n    b',
    html: '<p style="margin:1em 0">b</p>\n',
  },
  'a no-break space cannot separate a label from its destination': {
    source: '[a]:\u00a0http://e.com',
    html: '<p style="margin:1em 0">[a]:\u00a0http://e.com</p>\n',
  },
  'a tab ends a destination even after a backslash': {
    source: '[a]: http://e.com\\\tb',
    html: '<p style="margin:1em 0">[a]: http://e.com\\\tb</p>\n',
  },
  'spaces on the last line of an unclosed fence are kept': {
    source: '```\n  ',
    html: '<pre style="margin:1em 0;white-space:pre-wrap"><code>  </code></pre>\n',
  },
  'empty code in a tight list starts on its own line of HTML': {
    source: '- a\n  ```',
    html:
      '<ul style="margin:1em 0">\n<li>a\n' +
      '<pre style="margin:1em 0;white-space:pre-wrap"><code></code></pre>\n</li>\n</ul>\n',
  },
  'text after a definition continues its quote, as after any other text': {
    source: '> [a]: http://e.com\nb',
    html:
      '<blockquote style="margin:0;padding:0 0 0 1em;border-left:2px solid #ccc">\n' +
      '<p style="margin:1em 0">b</p>\n</blockquote>\n',
  },
  'two blank lines do not split a list after an empty item': {
    source: '-\n\n\n- a',
    html:
      '<ul style="margin:1em 0">\n<li><br>\n<div style="margin-top:1em"><br></div>\n</li>\n' +
      '<li>\n<p style="margin:1em 0">a</p>\n</li>\n</ul>\n',
  },
  'a line ending at the end keeps its empty line': {
    source: 'a\n',
    html: '<p style="margin:1em 0">a</p>\n<div style="margin-top:1em"><br></div>\n',
  },
  'an unclosed fence keeps the empty line it ends in': {
    source: '```\na\n',
    html: '<pre style="margin:1em 0;white-space:pre-wrap"><code>a\n\n</code></pre>\n',
  },
  'repeated blank lines keep their space': {
    source: 'a\tb  \n\n\n\n\tcode\ttab\n\n\n\nend   \n\n',
    html:
      '<p style="margin:1em 0">a\tb</p>\n<div style="margin-top:1em"><br></div>\n<div><br></div>\n' +
      '<pre style="margin:1em 0;white-space:pre-wrap"><code>code\ttab\n</code></pre>\n' +
      '<div style="margin-top:1em"><br></div>\n<div><br></div>\n<p style="margin:1em 0">end</p>\n<div style="margin-top:1em"><br></div>\n<div><br></div>\n',
  },
  'repeated blank lines keep their space in nested quotes': {
    source: '> a\n>\n> > b\n> >\n> >\n> > c\n>\n>\n> d',
    html:
      '<blockquote style="margin:0;padding:0 0 0 1em;border-left:2px solid #ccc">\n' +
      '<p style="margin:1em 0">a</p>\n' +
      '<blockquote style="margin:0;padding:0 0 0 1em;border-left:2px solid #ccc">\n' +
      '<p style="margin:1em 0">b</p>\n<div style="margin-top:1em"><br></div>\n<p style="margin:1em 0">c</p>\n' +
      '</blockquote>\n<div style="margin-top:1em"><br></div>\n<p style="margin:1em 0">d</p>\n</blockquote>\n',
  },
};
