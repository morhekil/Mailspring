import { renderEmail } from '../../../../markdown-editor/email.ts';
import { parse, type MarkdownDocument } from '../../../../markdown-editor/parser.ts';

export const MARKDOWN_BODY_START = '<div class="mailspring-markdown-body">';
const authoredEnd = '</div>';

export function renderAuthoredMarkdown(
  markdown: string | MarkdownDocument,
  render = renderEmail
): string {
  const rendered = render(typeof markdown === 'string' ? parse(markdown) : markdown);
  return rendered ? `${MARKDOWN_BODY_START}${rendered}${authoredEnd}` : '';
}

export function splitMarkdownBody(body: string): [string, string] {
  if (!body.startsWith(MARKDOWN_BODY_START)) return ['', body];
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
  return renderAuthoredMarkdown(markdown) + generated;
}

export function markdownSignatureSpacing(generated: string): string {
  // The authored block ends the last line, so one break leaves one blank line.
  return generated.replace(/^(?:\s*<br\s*\/?>){2,}\s*(?=<signature\b)/i, '<br>');
}
