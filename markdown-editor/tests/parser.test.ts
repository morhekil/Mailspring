import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outline } from './outline.ts';
import * as inline from '../inline.ts';
import { parse } from '../parser.ts';

function parses(name: string, fixtures: Record<string, string>) {
  test(name, () => {
    for (const [source, expected] of Object.entries(fixtures)) {
      assert.equal(outline(source), expected, JSON.stringify(source));
    }
  });
}

test('consecutive parses keep fresh offsets and references while reusing inline text', () => {
  const cache = new inline.InlineParseCache();
  const body =
    '## **Heading**\n\n> Two *quote*\n> lines.\n\n👩‍👧 &amp; `code` <https://example.test>\n\n' +
    '[read][docs]\n\n| a | b |\n|---|---|\n| x | `y` |\n\n';
  const scratch = `${body}[docs]: https://example.test/first`;
  const original = parse(scratch, cache);
  const drafts = [
    scratch,
    `An extra **line**.\n\n${body}[docs]: https://example.test/new`,
    body,
    `*x*\r\n\r\n${body}`,
    scratch,
  ];
  for (const source of drafts) assert.deepEqual(parse(source, cache), parse(source));
  assert.deepEqual(original, parse(scratch));
});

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
  'x****a*!*"': 'paragraph["x**" emphasis[<*> emphasis[<*> "a" <*>] "!" <*>] "\\""]',
  '**a\n  b**': 'paragraph[strong[<**> "a" softBreak"\\n" indent"  " "b" <**>]]',
});

parses('leaves unfinished bold and italic as text', {
  '**text': 'paragraph["**text"]',
  'text** ** a ** b*': 'paragraph["text** ** a ** b*"]',
  '**a*': 'paragraph["*" emphasis[<*> "a" <*>]]',
  '*a **b*': 'paragraph["*a *" emphasis[<*> "b" <*>]]',
});

parses('links to web and mail addresses', {
  '[Web](https://example.com) [**M**](mailto:a@example.com "To A")':
    'paragraph[link(form=inline href=https://example.com)[<[> "Web" <](https://example.com)>] ' +
    '" " link(form=inline href=mailto:a@example.com title=To A)' +
    '[<[> strong[<**> "M" <**>] <](mailto:a@example.com \\"To A\\")>]]',
  '[a](<HTTP://e.com/x y>) [b]( http://e.com/(z)\\) (t) ) [](http://e.com/é%20)':
    'paragraph[link(form=inline href=HTTP://e.com/x%20y)[<[> "a" <](<HTTP://e.com/x y>)>] " " ' +
    'link(form=inline href=http://e.com/(z)) title=t)[<[> "b" <]( http://e.com/(z)\\\\) (t) )>] " " ' +
    'link(form=inline href=http://e.com/%C3%A9%20)[<[> <](http://e.com/é%20)>]]',
  '[x](https://пример.рф/a) [y](mailto:a@пример.рф)':
    'paragraph[link(form=inline href=https://xn--e1afmkfd.xn--p1ai/a)' +
    '[<[> "x" <](https://пример.рф/a)>] " " ' +
    'link(form=inline href=mailto:a@xn--e1afmkfd.xn--p1ai)[<[> "y" <](mailto:a@пример.рф)>]]',
  '[a\nb](http://e.com\n"t")':
    'paragraph[link(form=inline href=http://e.com title=t)' +
    '[<[> "a" softBreak"\\n" "b" <](http://e.com> <\\n> <\\"t\\")>]]',
  'a* b* [**(**](http://e.com)':
    'paragraph["a* b* " link(form=inline href=http://e.com)[<[> strong[<**> "(" <**>] <](http://e.com)>]]',
  '*a [b*](http://e.com)':
    'paragraph["*a " link(form=inline href=http://e.com)[<[> "b*" <](http://e.com)>]]',
  '[a [b](http://e.com) c](http://f.com)':
    'paragraph["[a " link(form=inline href=http://e.com)[<[> "b" <](http://e.com)>] " c](http://f.com)"]',
});

parses('shows a link to any other destination exactly as typed', {
  '[**a**](javascript:alert(1)) *b*':
    'paragraph["[**a**](javascript:alert(1)) " emphasis[<*> "b" <*>]]',
  '[a](file:///x) [b](data:text/html,x) [c](../d) [e](/f) [g](http:/h) [i]()':
    'paragraph["[a](file:///x) [b](data:text/html,x) [c](../d) [e](/f) [g](http:/h) [i]()"]',
  '[*a* \n b](/c) d': 'paragraph["[*a*" space" " softBreak"\\n" indent" " "b](/c) d"]',
});

parses('leaves unfinished links as text', {
  '[a](http://e.com': 'paragraph["[a](http://e.com"]',
  '[a] (http://e.com) [b](http://e.com "t)':
    'paragraph["[a] (http://e.com) [b](http://e.com \\"t)"]',
  'a] [b *c*': 'paragraph["a] [b " emphasis[<*> "c" <*>]]',
});

parses('strikes text between double tildes only', {
  '~~a **b**~~ ~c~ ~~d~':
    'paragraph[strikethrough[<~~> "a " strong[<**> "b" <**>] <~~>] " ~c~ ~~d~"]',
  'x ~~~a~~~ b': 'paragraph["x ~" strikethrough[<~~> "a" <~~>] "~ b"]',
  'a ~~"b"~~~(c)': 'paragraph["a " strikethrough[<~~> "\\"b\\"" <~~>] "~(c)"]',
  'a ~~*b~~ c*': 'paragraph["a " strikethrough[<~~> "*b" <~~>] " c*"]',
});

parses('keeps inline code verbatim', {
  '`a *b* \\` c': 'paragraph[code[<`> "a *b* \\\\" <`>] " c"]',
  '``a ` b`` `` ` ``': 'paragraph[code[<``> "a ` b" <``>] " " code[<`` > "`" < ``>]]',
  '`  ` `a\nb`': 'paragraph[code[<`> "  " <`>] " " code[<`> "a" newline"\\n" "b" <`>]]',
  '`a ``b *c*': 'paragraph["`a ``b " emphasis[<*> "c" <*>]]',
  '*a `b* c`': 'paragraph["*a " code[<`> "b* c" <`>]]',
  '[a `](http://e.com)`': 'paragraph["[a " code[<`> "](http://e.com)" <`>]]',
});

parses('hides the backslash of an escaped character', {
  '\\*a\\* \\a \\\\ \\':
    'paragraph[escape[<\\\\> "*"] "a" escape[<\\\\> "*"] " \\\\a " escape[<\\\\> "\\\\"] " \\\\"]',
  '\\``a` \\``': 'paragraph[escape[<\\\\> "`"] code[<`> "a" <`>] " " escape[<\\\\> "`"] "`"]',
});

test('escapes every ASCII punctuation character', () => {
  for (const character of '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~') {
    const source = `x \\${character}`;
    const slice = JSON.stringify(character);
    assert.equal(outline(source), `paragraph["x " escape[<\\\\> ${slice}]]`);
  }
});

parses('breaks lines after a backslash or two spaces', {
  'a\\\nb  \r\n c \nd\\':
    'paragraph["a" hardBreak[<\\\\> newline"\\n"] "b" hardBreak[space"  " newline"\\r\\n"] indent" " ' +
    '"c" space" " softBreak"\\n" "d\\\\"]',
});

parses('links addresses in angle brackets', {
  '<https://e.com/*a*?b> *<a.b@example.com>* <MAILTO:a@b.c>':
    'paragraph[link(form=autolink href=https://e.com/*a*?b)[<<> "https://e.com/*a*?b" <>>] " " ' +
    'emphasis[<*> link(form=autolink href=mailto:a.b@example.com)[<<> "a.b@example.com" <>>] <*>] ' +
    '" " link(form=autolink href=MAILTO:a@b.c)[<<> "MAILTO:a@b.c" <>>]]',
  '<javascript:*a*> <file:///x> <b>*c*</b> < a@b.c> <http://e.com x> <':
    'paragraph["<javascript:*a*> <file:///x> <b>" emphasis[<*> "c" <*>] ' +
    '"</b> < a@b.c> <http://e.com x> <"]',
  'https://e.com www.e.com a@b.c': 'paragraph["https://e.com www.e.com a@b.c"]',
  '[a <http://e.com> b](http://f.com)':
    'paragraph["[a " link(form=autolink href=http://e.com)[<<> "http://e.com" <>>] " b](http://f.com)"]',
});

parses('decodes character references without changing the source', {
  '&amp; &#42;a&#x2A; &Eacute;&hellip; &#0;':
    'paragraph["&amp;"="&" " " "&#42;"="*" "a" "&#x2A;"="*" " " "&Eacute;"="É" "&hellip;"="…" ' +
    '" " "&#0;"="�"]',
  '&amp &nope; &#12345678; &constructor; \\&amp; `&amp;`':
    'paragraph["&amp &nope; &#12345678; &constructor; " escape[<\\\\> "&"] "amp; " code[<`> "&amp;" <`>]]',
  '[a](http://e.com/?a&amp;b "&quot;") [b](jav&#x61;script:x) [c](http&#58;//e.com)':
    'paragraph[link(form=inline href=http://e.com/?a&b title=")' +
    '[<[> "a" <](http://e.com/?a&amp;b \\"&quot;\\")>] " [b](jav&#x61;script:x) " ' +
    'link(form=inline href=http://e.com)[<[> "c" <](http&#58;//e.com)>]]',
});

parses('shows images and HTML exactly as typed', {
  '![a](b) ![*a*](https://e.com/_x_ "t") *c*':
    'paragraph["![a](b) ![*a*](https://e.com/_x_ \\"t\\") " emphasis[<*> "c" <*>]]',
  '[![a](http://e.com/i)](http://e.com)':
    'paragraph[link(form=inline href=http://e.com)[<[> "![a](http://e.com/i)" <](http://e.com)>]]',
  '![a *b*] !\\[a](http://e.com)':
    'paragraph["![a " emphasis[<*> "b" <*>] "] !" escape[<\\\\> "["] "a](http://e.com)"]',
  '<img src=x onerror=alert(1)> <!-- a -->': 'paragraph["<img src=x onerror=alert(1)> <!-- a -->"]',
  '<div>\n**a**\n</div>':
    'paragraph["<div>" softBreak"\\n" strong[<**> "a" <**>] softBreak"\\n" "</div>"]',
});

parses('reads headings of six levels', {
  '# a\n###### *b* ##  \nc':
    'heading(level=1)[<# > "a"] newline"\\n" ' +
    'heading(level=6)[<###### > emphasis[<*> "b" <*>] < ##  >] newline"\\n" paragraph["c"]',
  '  ## a#  \r\n#\n##\t##':
    'indent"  " heading(level=2)[<## > "a#" space"  "] newline"\\r\\n" ' +
    'heading(level=1)[<#>] newline"\\n" heading(level=2)[<##\\t> <##>]',
  '#hashtag\n####### seven\n\\# no':
    'paragraph["#hashtag" softBreak"\\n" "####### seven" softBreak"\\n" escape[<\\\\> "#"] " no"]',
  'a\n# b': 'paragraph["a"] newline"\\n" heading(level=1)[<# > "b"]',
});

parses('reads horizontal rules', {
  'a\n\n---\n ** * ** \n_ _ _\nb\n***':
    'paragraph["a"] newline"\\n" blank"\\n" rule[<--->] newline"\\n" indent" " rule[<** * ** >] ' +
    'newline"\\n" rule[<_ _ _>] newline"\\n" paragraph["b"] newline"\\n" rule[<***>]',
  '--\n\n_ _ a': 'paragraph["--"] newline"\\n" blank"\\n" paragraph["_ _ a"]',
});

parses('keeps fenced code verbatim', {
  'a\n```js  x\n *a*\n\n  &amp;  \n```\nb':
    'paragraph["a"] newline"\\n" codeBlock(fenced=true info=js  x)[<```js  x\\n> " *a*" ' +
    'newline"\\n" newline"\\n" "  &amp;  " newline"\\n" <```>] newline"\\n" paragraph["b"]',
  '~~~~ `\\*`\r\n~~~\r\n~~~~~ ':
    'codeBlock(fenced=true info=`*`)[<~~~~ `\\\\*`\\r\\n> "~~~" newline"\\r\\n" <~~~~~ >]',
  '  ```\n   a\n b\n\tc\n    ```\n ```':
    'indent"  " codeBlock(fenced=true)[<```\\n> indent"  " " a" newline"\\n" indent" " "b" newline"\\n" ' +
    '"\\t"="  " "c" newline"\\n" indent"  " "  ```" newline"\\n" indent" " <```>]',
  '```\n```': 'codeBlock(fenced=true)[<```\\n> <```>]',
  ' ```\n \ta': 'indent" " codeBlock(fenced=true)[<```\\n> indent" " "\\ta"]',
  '``` a`b\n``\nc': 'paragraph["``` a`b" softBreak"\\n" "``" softBreak"\\n" "c"]',
});

parses('runs an unclosed fence to the end, trailing line endings included', {
  '```\na\n\n': 'codeBlock(fenced=true)[<```\\n> "a" newline"\\n" newline"\\n"]',
  '```': 'codeBlock(fenced=true)[<```>]',
});

parses('ends a quote at the first line without its marker', {
  '> a\n> **b\n>c**\nd':
    'blockquote[quoteMarker">" indent" " paragraph["a" softBreak"\\n" quoteMarker">" indent" " ' +
    'strong[<**> "b" softBreak"\\n" quoteMarker">" "c" <**>]]] newline"\\n" paragraph["d"]',
  '> > a\n> b\n\nc':
    'blockquote[quoteMarker">" indent" " blockquote[quoteMarker">" indent" " paragraph["a"]] newline"\\n" ' +
    'quoteMarker">" indent" " paragraph["b"]] newline"\\n" blank"\\n" paragraph["c"]',
  '> a\n    b':
    'blockquote[quoteMarker">" indent" " paragraph["a"]] newline"\\n" indent"    " codeBlock(fenced=false)["b"]',
  '> [a]: http://e.com\n"t"':
    'blockquote[quoteMarker">" indent" " definition[<[a]: http://e.com>]] newline"\\n" paragraph["\\"t\\""]',
});

parses('ends a quote in a list item without ending the item', {
  '- > a\n  b\nc':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " blockquote[' +
    'quoteMarker">" indent" " paragraph["a"]] newline"\\n" indent"  " paragraph["b"]]] newline"\\n" paragraph["c"]',
  '- > a\nb':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " blockquote[' +
    'quoteMarker">" indent" " paragraph["a"]]]] newline"\\n" paragraph["b"]',
});

parses('ends a list item at the first line without its indentation', {
  '- a\n  b\nc':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " ' +
    'paragraph["a" softBreak"\\n" indent"  " "b"]]] newline"\\n" paragraph["c"]',
  '10. a\n    b\n   c':
    'list(ordered=true start=10 tight=true)[listItem(number=10)[listMarker"10." indent" " ' +
    'paragraph["a" softBreak"\\n" indent"    " "b"]]] newline"\\n" indent"   " paragraph["c"]',
  '- a\n  - b\n  c\nd':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " paragraph["a"] ' +
    'newline"\\n" indent"  " list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" ' +
    'indent" " paragraph["b"]]] newline"\\n" indent"  " paragraph["c"]]] newline"\\n" paragraph["d"]',
  '> - a\n>   b\n> c\nd':
    'blockquote[quoteMarker">" indent" " list(ordered=false start=1 tight=true)[listItem(number=1)[' +
    'listMarker"-" indent" " paragraph["a" softBreak"\\n" quoteMarker">" indent"   " "b"]]] newline"\\n" ' +
    'quoteMarker">" indent" " paragraph["c"]] newline"\\n" paragraph["d"]',
  '- > - a\n  > b':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " blockquote[' +
    'quoteMarker">" indent" " list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" ' +
    'indent" " paragraph["a"]]] newline"\\n" indent"  " quoteMarker">" indent" " paragraph["b"]]]]',
});

parses('keeps blank lines, code and lists in quotes', {
  '> a\n>\n>  \n> # b\nc':
    'blockquote[quoteMarker">" indent" " paragraph["a"] newline"\\n" quoteMarker">" blank"\\n" ' +
    'quoteMarker">" blank"  \\n" quoteMarker">" indent" " heading(level=1)[<# > "b"]] newline"\\n" paragraph["c"]',
  '> ```\n> a\nb':
    'blockquote[quoteMarker">" indent" " codeBlock(fenced=true)[<```\\n> quoteMarker">" indent" " "a" newline"\\n"]] ' +
    'paragraph["b"]',
  '  >\n> a\n>  \n':
    'indent"  " blockquote[quoteMarker">" newline"\\n" quoteMarker">" indent" " paragraph["a"] newline"\\n" ' +
    'quoteMarker">" blank"  \\n"]',
  '- > a\n  > ':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " blockquote[' +
    'quoteMarker">" indent" " paragraph["a"] newline"\\n" indent"  " quoteMarker">" blank" "]]]',
});

parses('reads bullet and ordered lists', {
  'a\n- b\n- *c*\n\nd':
    'paragraph["a"] newline"\\n" list(ordered=false start=1 tight=true)[' +
    'listItem(number=1)[listMarker"-" indent" " paragraph["b"]] newline"\\n" ' +
    'listItem(number=2)[listMarker"-" indent" " paragraph[emphasis[<*> "c" <*>]]]] ' +
    'newline"\\n" blank"\\n" paragraph["d"]',
  '5. a\n1.  b\n1) c':
    'list(ordered=true start=5 tight=true)[' +
    'listItem(number=5)[listMarker"5." indent" " paragraph["a"]] newline"\\n" ' +
    'listItem(number=6)[listMarker"1." indent"  " paragraph["b"]]] newline"\\n" ' +
    'list(ordered=true start=1 tight=true)[listItem(number=1)[listMarker"1)" indent" " paragraph["c"]]]',
  '- a\n  b\n  c\n  - d\n+ e':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " ' +
    'paragraph["a" softBreak"\\n" indent"  " "b" softBreak"\\n" indent"  " "c"] newline"\\n" indent"  " ' +
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " paragraph["d"]]]]] newline"\\n" ' +
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"+" indent" " paragraph["e"]]]',
  '- [ ] task\n- \n-':
    'list(ordered=false start=1 tight=true)[' +
    'listItem(number=1)[listMarker"-" indent" " paragraph["[ ] task"]] newline"\\n" ' +
    'listItem(number=2)[listMarker"-" indent" "] newline"\\n" listItem(number=3)[listMarker"-"]]',
  'a\n2. b\n*\n-c\n1.c':
    'paragraph["a" softBreak"\\n" "2. b" softBreak"\\n" "*" softBreak"\\n" "-c" softBreak"\\n" "1.c"]',
});

parses('makes a list loose when a blank line separates its content', {
  '- a\n\n- b':
    'list(ordered=false start=1 tight=false)[listItem(number=1)[listMarker"-" indent" " paragraph["a"]] ' +
    'newline"\\n" blank"\\n" listItem(number=2)[listMarker"-" indent" " paragraph["b"]]]',
  '1. a\n\n   b\n\n c':
    'list(ordered=true start=1 tight=false)[listItem(number=1)[listMarker"1." indent" " paragraph["a"] ' +
    'newline"\\n" blank"\\n" indent"   " paragraph["b"]]] newline"\\n" blank"\\n" indent" " paragraph["c"]',
  '- a\n  - b\n\n    c':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " paragraph["a"] ' +
    'newline"\\n" indent"  " list(ordered=false start=1 tight=false)[listItem(number=1)[listMarker"-" ' +
    'indent" " paragraph["b"] newline"\\n" blank"\\n" indent"    " paragraph["c"]]]]]',
  '- > a\n  >\n- ```\n\n  ```\n-\n\n  b':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " blockquote[' +
    'quoteMarker">" indent" " paragraph["a"] newline"\\n" indent"  " quoteMarker">" blank"\\n"]] ' +
    'listItem(number=2)[listMarker"-" indent" " codeBlock(fenced=true)[<```\\n> newline"\\n" indent"  " <```>]] ' +
    'newline"\\n" listItem(number=3)[listMarker"-"]] newline"\\n" blank"\\n" indent"  " paragraph["b"]',
});

parses('reads indented code outside paragraphs', {
  '    a *b*\n\n      \n\t  c\n\n\nd':
    'indent"    " codeBlock(fenced=false)["a *b*" newline"\\n" newline"\\n" indent"    " "  " newline"\\n" ' +
    'indent"\\t" "  c"] newline"\\n" blank"\\n" blank"\\n" paragraph["d"]',
  'a\n    b\n# c\n    d\n \n':
    'paragraph["a" softBreak"\\n" indent"    " "b"] newline"\\n" heading(level=1)[<# > "c"] newline"\\n" ' +
    'indent"    " codeBlock(fenced=false)["d"] newline"\\n" blank" \\n"',
  '>\t\ta\n>\n>     b':
    'blockquote[quoteMarker">" indent"\\t" codeBlock(fenced=false)["\\t"="  " "a" newline"\\n" quoteMarker">" ' +
    'newline"\\n" quoteMarker">" indent"     " "b"]]',
  '-      a\nb':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent"     " ' +
    'codeBlock(fenced=false)[" a"]]] newline"\\n" paragraph["b"]',
});

parses('reads underlined headings', {
  'a\n*b*\n===\n\nc  \n  --  \nd':
    'heading(level=1)["a" softBreak"\\n" emphasis[<*> "b" <*>] <\\n> <===>] newline"\\n" blank"\\n" ' +
    'heading(level=2)["c" space"  " <\\n> indent"  " <--  >] newline"\\n" paragraph["d"]',
  'text\n-': 'heading(level=2)["text" <\\n> <->]',
  '> a\n> ---\n> b\n===':
    'blockquote[quoteMarker">" indent" " heading(level=2)["a" <\\n> quoteMarker">" indent" " <--->] ' +
    'newline"\\n" quoteMarker">" indent" " paragraph["b"]] newline"\\n" paragraph["==="]',
  '===\na\n    ===\n= =\n==a':
    'paragraph["===" softBreak"\\n" "a" softBreak"\\n" indent"    " "===" softBreak"\\n" "= =" softBreak"\\n" "==a"]',
  '- a\n---':
    'list(ordered=false start=1 tight=true)[listItem(number=1)[listMarker"-" indent" " paragraph["a"]]] ' +
    'newline"\\n" rule[<--->]',
});

parses('reads tables', {
  'a\n| b | *c* |\n|:-:|--:|\n| d |\n\ne':
    'paragraph["a"] newline"\\n" table(align=center,right)[' +
    'tableRow(header=true)[<|> space" " tableCell(align=center)["b"] space" " <|> space" " ' +
    'tableCell(align=right)[emphasis[<*> "c" <*>]] space" " <|>] newline"\\n" <|:-:|--:|> newline"\\n" ' +
    'tableRow(header=false)[<|> space" " tableCell(align=center)["d"] space" " <|>]] newline"\\n" ' +
    'blank"\\n" paragraph["e"]',
  '> a|b\\|`\\|`\n> :-|-\n> |c|d\n> # e':
    'blockquote[quoteMarker">" indent" " table(align=left,)[tableRow(header=true)[' +
    'tableCell(align=left)["a"] <|> tableCell["b" <\\\\> "|" code[<`> <\\\\> "|" <`>]]] newline"\\n" ' +
    'quoteMarker">" indent" " <:-|-> newline"\\n" quoteMarker">" indent" " ' +
    'tableRow(header=false)[<|> tableCell(align=left)["c"] <|> tableCell["d"]]] newline"\\n" ' +
    'quoteMarker">" indent" " heading(level=1)[<# > "e"]]',
  '|a|\n---\nb|c|\n||':
    'table(align=)[tableRow(header=true)[<|> tableCell["a"] <|>] newline"\\n" <---> newline"\\n" ' +
    'tableRow(header=false)[tableCell["b"] <|c|>] newline"\\n" tableRow(header=false)[<|> tableCell[] <|>]]',
});

parses('leaves near-tables as text', {
  'a|b\n-|-|-\n\na\n-|-':
    'paragraph["a|b" softBreak"\\n" "-|-|-"] newline"\\n" blank"\\n" paragraph["a" softBreak"\\n" "-|-"]',
  'a\n    b|c\n-|-': 'paragraph["a" softBreak"\\n" indent"    " "b|c" softBreak"\\n" "-|-"]',
  '> a\nb|c\n> -|-':
    'blockquote[quoteMarker">" indent" " paragraph["a"]] newline"\\n" paragraph["b|c"] newline"\\n" ' +
    'blockquote[quoteMarker">" indent" " paragraph["-|-"]]',
  '|a|b|\n|-|x|': 'paragraph["|a|b|" softBreak"\\n" "|-|x|"]',
});

const reference = 'link(form=reference href=http://e.com';

parses('resolves reference links defined anywhere', {
  '[*a*][R  s] [r S][] [r s]\n\n> [R\n> s]: http://e.com "t"':
    `paragraph[${reference} title=t)[<[> emphasis[<*> "a" <*>] <][R  s]>] " " ` +
    `${reference} title=t)[<[> "r S" <][]>] " " ${reference} title=t)[<[> "r s" <]>]] newline"\\n" blank"\\n" ` +
    'blockquote[quoteMarker">" indent" " definition[<[R> <\\n> quoteMarker">" indent" " <s]: http://e.com \\"t\\">]]',
  '[a]: <http://e.com>\n[b]:\n  http://f.com\n  "t\n  u"  \nc [a] [b]':
    'definition[<[a]: <http://e.com>>] newline"\\n" ' +
    'definition[<[b]:> <\\n> indent"  " <http://f.com> <\\n> indent"  " <\\"t> <\\n> indent"  " <u\\"  >] newline"\\n" ' +
    `paragraph["c " ${reference})[<[> "a" <]>] " " link(form=reference href=http://f.com title=t\nu)[<[> "b" <]>]]`,
  '[a]: http://e.com\n[a]: http://f.com\n===\n[a]':
    'definition[<[a]: http://e.com>] newline"\\n" definition[<[a]: http://f.com>] newline"\\n" ' +
    `paragraph["===" softBreak"\\n" ${reference})[<[> "a" <]>]]`,
  '[a]: http://e.com\n|b|\n|-|':
    'definition[<[a]: http://e.com>] newline"\\n" table(align=)[tableRow(header=true)' +
    '[<|> tableCell["b"] <|>] newline"\\n" <|-|>]',
  '[a]: http://e.com\n"t" b [a]': `definition[<[a]: http://e.com>] newline"\\n" paragraph["\\"t\\" b " ${reference})[<[> "a" <]>]]`,
  '![a] ![b][a] [[a]]\n\n[a]: http://e.com': `paragraph["![a] ![b][a] [" ${reference})[<[> "a" <]>] "]"] newline"\\n" blank"\\n" definition[<[a]: http://e.com>]`,
});

parses('leaves references without a usable definition as text', {
  '[a][b] [c][] [d]': 'paragraph["[a][b] [c][] [d]"]',
  '[a]: javascript:x\n\n[a]':
    'paragraph["[a]: javascript:x"] newline"\\n" blank"\\n" paragraph["[a]"]',
  '[a]: http://e.com b\n\n[ ]: http://e.com\n\nc\n[a]: http://e.com':
    'paragraph["[a]: http://e.com b"] newline"\\n" blank"\\n" paragraph["[ ]: http://e.com"] newline"\\n" blank"\\n" ' +
    'paragraph["c" softBreak"\\n" "[a]: http://e.com"]',
  '[a][constructor] [toString]': 'paragraph["[a][constructor] [toString]"]',
});
