import { renderEmail } from '../../../../markdown-editor/email.ts';
import { parse, type MarkdownDocument } from '../../../../markdown-editor/parser.ts';

export function renderMarkdown(markdown: string | MarkdownDocument): string {
  return renderEmail(typeof markdown === 'string' ? parse(markdown) : markdown);
}

const authoredStart = '<div class="mailspring-markdown-body">';
const authoredEnd = '</div>';

export function splitMarkdownBody(body: string): [string, string] {
  if (!body.startsWith(authoredStart)) return ['', body];
  // Authored HTML has a div for each blank line. The renderer escapes any div that a writer types.
  let depth = 0;
  for (const { 0: tag, index } of body.matchAll(/<\/?div\b/g)) {
    depth += tag === '<div' ? 1 : -1;
    if (depth === 0) {
      const end = index + authoredEnd.length;
      return [body.slice(0, end), body.slice(end)];
    }
  }
  return ['', body];
}

export function replaceMarkdownBody(markdown: string | MarkdownDocument, body: string): string {
  const [, generated] = splitMarkdownBody(body);
  const rendered = renderMarkdown(markdown);
  return rendered ? `${authoredStart}${rendered}${authoredEnd}${generated}` : generated;
}
