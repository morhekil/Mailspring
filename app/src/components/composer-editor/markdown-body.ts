const MarkdownIt = require('markdown-it');

const parser = new MarkdownIt({ html: false }).disable('image');
parser.validateLink = (url: string) => /^(https?:\/\/|mailto:)/i.test(url);

export function renderMarkdown(source: string): string {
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
