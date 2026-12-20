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
    '<h1>Heading</h1>',
    '<p>First <strong>bold</strong> and <em>italic</em><br>',
    'Second <code>x &lt; y</code></p>',
    '<ul>\n<li>one</li>\n<li>two</li>\n</ul>',
    '<ol>\n<li>ordered</li>\n</ol>',
    '<blockquote>\n<p>quoted</p>\n</blockquote>',
    '<pre><code class="language-js">  code\n</code></pre>',
    '<a href="https://example.com">Web</a>',
    '<a href="mailto:test@example.com">Mail</a>',
    '&lt;img src=x onerror=alert(1)&gt;',
  ]) {
    expect(html).toContain(fragment);
  }
  expect(html).not.toMatch(/<img|href="(?:javascript|file):/i);
  expect(renderMarkdown(' \n\n')).toBe('');
});
