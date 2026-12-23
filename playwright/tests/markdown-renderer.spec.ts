import { expect, test } from '@playwright/test';

const markdownBody = () =>
  require('../../app/src/components/composer-editor/markdown-body') as {
    renderAuthoredMarkdown: (source: string) => string;
    splitMarkdownBody: (body: string) => [string, string];
    replaceMarkdownBody: (source: string, body: string) => string;
  };

test('renders email Markdown with safe links and literal HTML', () => {
  const { renderAuthoredMarkdown } = markdownBody();
  const html = renderAuthoredMarkdown(
    '# Heading\n\nFirst **bold** and *italic*  \nSecond `x < y`\n\n' +
      '- one\n- two\n\n1. ordered\n\n> quoted\n\n```js\n  code\n```\n\n' +
      '[Web](https://example.com) [Mail](mailto:test@example.com)\n\n' +
      '<img src=x onerror=alert(1)>\n\n' +
      '[Blocked](javascript:alert%281%29) [Encoded](jav&#x61;script:alert%281%29) ' +
      '[Local](file:///private/example) ![Remote](https://example.com/pixel)'
  );

  for (const fragment of [
    '<h1 style="margin:0">Heading</h1>',
    '<p style="margin:0">First <strong>bold</strong> and <em>italic</em><br>',
    'Second <code>x &lt; y</code></p>',
    '<ul style="margin:0">\n<li>one</li>\n<li>two</li>\n</ul>',
    '<ol style="margin:0">\n<li>ordered</li>\n</ol>',
    '<blockquote style="margin:0;padding:0 0 0 1em;border-left:2px solid #ccc">\n' +
      '<p style="margin:0">quoted</p>\n</blockquote>',
    '<pre style="margin:0;white-space:pre-wrap"><code class="language-js">  code\n</code></pre>',
    '<a href="https://example.com">Web</a>',
    '<a href="mailto:test@example.com">Mail</a>',
    '&lt;img src=x onerror=alert(1)&gt;',
  ]) {
    expect(html).toContain(fragment);
  }
  expect(html).not.toMatch(/<img|href="(?:javascript|file):/i);
  expect(renderAuthoredMarkdown('')).toBe('');
});

const suffix =
  '<br/><signature id="a"><div>Sam</div></signature>' +
  '<div class="gmail_quote"><div>Hi</div>\r\n<div class="mailspring-markdown-body">Old</div></div>';

test('separates the authored text from the signature and quote when it contains blank lines', () => {
  const { splitMarkdownBody, replaceMarkdownBody } = markdownBody();
  for (const source of ['one\n\ntwo\n', '- a\n\n\n- b', '> a\n>\n> b', '`</div>`\n\n<div>', '\n']) {
    const body = replaceMarkdownBody(source, suffix);
    const [authored, generated] = splitMarkdownBody(body);
    expect(generated).toBe(suffix);
    expect(authored + generated).toBe(body);
    expect(replaceMarkdownBody('', body)).toBe(suffix);
  }
});

test('replaces the authored text of a draft saved with paragraph margins', () => {
  const { replaceMarkdownBody } = markdownBody();
  const saved =
    '<div class="mailspring-markdown-body"><p style="margin:1em 0">one\ntwo</p>\n</div>' + suffix;
  const body = replaceMarkdownBody('one\ntwo\n\nthree', saved);
  expect(body).toBe(
    '<div class="mailspring-markdown-body"><p style="margin:0">one<br>\ntwo</p>\n' +
      '<div><br></div>\n<p style="margin:0">three</p>\n</div>' +
      suffix
  );
  expect(replaceMarkdownBody('one\ntwo\n\nthree', body)).toBe(body);
});

test('leaves a body without a complete authored part alone', () => {
  const { splitMarkdownBody } = markdownBody();
  for (const body of ['', suffix, '<div class="mailspring-markdown-body"><div>a</div>']) {
    expect(splitMarkdownBody(body)).toEqual(['', body]);
  }
});
