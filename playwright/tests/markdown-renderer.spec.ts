import { expect, test } from '@playwright/test';

test('renders email Markdown with safe links and literal HTML', () => {
  const { renderMarkdown } = require('../../app/src/components/composer-editor/markdown-body');
  const html = renderMarkdown(
    '# Heading\n\nFirst **bold** and *italic*  \nSecond `x < y`\n\n' +
      '- one\n- two\n\n1. ordered\n\n> quoted\n\n```js\n  code\n```\n\n' +
      '[Web](https://example.com) [Mail](mailto:test@example.com)\n\n' +
      '<img src=x onerror=alert(1)>\n\n' +
      '[Blocked](javascript:alert%281%29) [Encoded](jav&#x61;script:alert%281%29) ' +
      '[Local](file:///private/example) ![Remote](https://example.com/pixel)'
  );

  for (const fragment of [
    '<h1 style="margin:.67em 0">Heading</h1>',
    '<p style="margin:1em 0">First <strong>bold</strong> and <em>italic</em><br>',
    'Second <code>x &lt; y</code></p>',
    '<ul style="margin:1em 0">\n<li>one</li>\n<li>two</li>\n</ul>',
    '<ol style="margin:1em 0">\n<li>ordered</li>\n</ol>',
    '<blockquote style="margin:0;padding:0 0 0 1em;border-left:2px solid #ccc">\n' +
      '<p style="margin:1em 0">quoted</p>\n</blockquote>',
    '<pre style="margin:1em 0;white-space:pre-wrap"><code class="language-js">  code\n</code></pre>',
    '<a href="https://example.com">Web</a>',
    '<a href="mailto:test@example.com">Mail</a>',
    '&lt;img src=x onerror=alert(1)&gt;',
  ]) {
    expect(html).toContain(fragment);
  }
  expect(html).not.toMatch(/<img|href="(?:javascript|file):/i);
  expect(renderMarkdown(' \n\n')).toBe('');
});

test('styles every block, keeps nested lists tight and never emits a div', () => {
  const { renderMarkdown } = require('../../app/src/components/composer-editor/markdown-body');
  const html = renderMarkdown(
    '- one\n  - two\n    1. three\n\ntext\n\n- four\n\n    <pre>\n\n```\n<div></div>\n```\n\n' +
      '| a |\n| :-: |\n| b |\n\n<div>raw</div>'
  );
  expect(html.match(/<[uo]l style="[^"]*"/g)).toEqual([
    '<ul style="margin:1em 0"',
    '<ul style="margin:0"',
    '<ol style="margin:0"',
    '<ul style="margin:1em 0"',
  ]);
  expect(html).toContain('<td style="text-align:center">b</td>');
  expect(html).not.toMatch(/<(?:p|pre|ul|ol)>|<\/?div/);
});
