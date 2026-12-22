const MarkdownIt = require('markdown-it');

const parser = new MarkdownIt({ html: false }).disable('image');
parser.validateLink = (url: string) => /^(https?:\/\/|mailto:)/i.test(url);

// Mail clients restyle bare elements (Mailspring's own viewer removes paragraph margins), so
// the message carries its spacing inline. The values are the browser defaults, except where
// they differ between the composer preview and the viewer: blockquote and pre.
const blockStyles: Record<string, string> = {
  p: 'margin:1em 0',
  h1: 'margin:.67em 0',
  h2: 'margin:.83em 0',
  h3: 'margin:1em 0',
  h4: 'margin:1.33em 0',
  h5: 'margin:1.67em 0',
  h6: 'margin:2.33em 0',
  ul: 'margin:1em 0',
  ol: 'margin:1em 0',
  blockquote: 'margin:0;padding:0 0 0 1em;border-left:2px solid #ccc',
};
const preStyle = 'margin:1em 0;white-space:pre-wrap';

parser.core.ruler.push('inline_block_styles', ({ tokens }) => {
  let listDepth = 0;
  for (const token of tokens) {
    const isList = token.tag === 'ul' || token.tag === 'ol';
    if (isList && token.nesting === -1) listDepth--;
    if (token.nesting === 1 && blockStyles[token.tag]) {
      token.attrSet('style', isList && listDepth > 0 ? 'margin:0' : blockStyles[token.tag]);
    }
    if (isList && token.nesting === 1) listDepth++;
  }
});

// The stock fence rule puts token attributes on <code>, so both rules get the style here.
for (const rule of ['fence', 'code_block']) {
  const render = parser.renderer.rules[rule];
  parser.renderer.rules[rule] = (...args) =>
    render(...args).replace('<pre>', `<pre style="${preStyle}">`);
}

export function renderMarkdown(source: string): string {
  // Ceiling: callers render the full source on every keystroke. Fine up to ~150 KB of
  // ordinary Markdown; markdown-it is superlinear on long runs of unclosed delimiters.
  return parser.render(source);
}

const authoredStart = '<div class="mailspring-markdown-body">';
const authoredEnd = '</div>';

export function splitMarkdownBody(body: string): [string, string] {
  if (!body.startsWith(authoredStart)) return ['', body];
  // The parser never emits a div inside this wrapper because raw HTML is disabled.
  const close = body.indexOf(authoredEnd, authoredStart.length);
  if (close === -1) return ['', body];
  const end = close + authoredEnd.length;
  return [body.slice(0, end), body.slice(end)];
}

export function replaceMarkdownBody(source: string, body: string): string {
  const [, generated] = splitMarkdownBody(body);
  const rendered = renderMarkdown(source);
  return rendered ? `${authoredStart}${rendered}${authoredEnd}${generated}` : generated;
}
