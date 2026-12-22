import type { MarkdownDocument, MarkdownElement, MarkdownLeaf, MarkdownNode } from './parser.ts';

/** Renders the HTML fragment a writer sends. The host adds its wrapper, signature and quote. */
export function renderEmail(document: MarkdownDocument): string {
  const { source } = document;

  // Text inside a block that only holds other blocks is structure, not content.
  const blocks = (nodes: MarkdownNode[]): string =>
    nodes.map((node) => ('children' in node ? element(node) : '')).join('');

  const content = (nodes: MarkdownNode[]): string =>
    nodes.map((node) => ('children' in node ? element(node) : leaf(node))).join('');

  const leaf = ({ kind, from, to, value }: MarkdownLeaf): string => {
    if (kind === 'text') return escapeHtml(value ?? source.slice(from, to));
    if (kind === 'softBreak') return '<br>\n';
    return kind === 'newline' ? ' ' : '';
  };

  const element = (node: MarkdownElement): string => {
    switch (node.kind) {
      case 'paragraph':
        return `<p style="margin:1em 0">${content(node.children)}</p>\n`;
      case 'strong':
        return `<strong>${content(node.children)}</strong>`;
      case 'emphasis':
        return `<em>${content(node.children)}</em>`;
      case 'strikethrough':
        return `<s>${content(node.children)}</s>`;
      case 'code':
        return `<code>${content(node.children)}</code>`;
      case 'escape':
        return content(node.children);
      case 'hardBreak':
        return '<br>\n';
      case 'link': {
        const title = node.title && ` title="${escapeHtml(node.title)}"`;
        return `<a href="${escapeHtml(node.href)}"${title}>${content(node.children)}</a>`;
      }
      default:
        return '';
    }
  };

  return blocks(document.children);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
