import type {
  Align,
  MarkdownDocument,
  MarkdownElement,
  MarkdownLeaf,
  MarkdownNode,
} from './parser.ts';

// Mail clients restyle bare elements, so every block carries its own spacing.
const headingMargin = { 1: '.67em', 2: '.83em', 3: '1em', 4: '1.33em', 5: '1.67em', 6: '2.33em' };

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

  let listDepth = 0;

  const list = (node: MarkdownElement & { kind: 'list' }): string => {
    const tag = node.ordered ? 'ol' : 'ul';
    const start = node.ordered && node.start !== 1 ? ` start="${node.start}"` : '';
    const margin = listDepth ? '0' : '1em 0';
    listDepth++;
    const items = node.children.map((child) =>
      child.kind === 'listItem' ? `<li>${itemContent(child, node.tight)}</li>\n` : ''
    );
    listDepth--;
    return `<${tag}${start} style="margin:${margin}">\n${items.join('')}</${tag}>\n`;
  };

  /** The paragraphs of a tight list have no element of their own. */
  const itemContent = (item: MarkdownElement, tight: boolean): string => {
    let html = '';
    for (const node of item.children) {
      if (!('children' in node) || node.kind === 'definition') continue;
      if (tight && node.kind === 'paragraph') html += content(node.children);
      else html += (html.endsWith('\n') ? '' : '\n') + element(node);
    }
    return html;
  };

  const table = ({ align, children }: MarkdownElement & { kind: 'table' }): string => {
    const [header, ...rows] = children.filter((node) => node.kind === 'tableRow');
    const body = rows.map((node) => row(node, 'td', align)).join('');
    return (
      `<table>\n<thead>\n${row(header, 'th', align)}</thead>\n` +
      `${body && `<tbody>\n${body}</tbody>\n`}</table>\n`
    );
  };

  const row = ({ children }: MarkdownElement, tag: 'th' | 'td', columns: Align[]): string => {
    const cells = children.filter((node) => node.kind === 'tableCell');
    const html = columns.map((align, column) => {
      const style = align && ` style="text-align:${align}"`;
      return `<${tag}${style}>${content(cells[column]?.children ?? [])}</${tag}>\n`;
    });
    return `<tr>\n${html.join('')}</tr>\n`;
  };

  const code = ({ info, fenced, children }: MarkdownElement & { kind: 'codeBlock' }): string => {
    const [language] = info.split(/\s/);
    const name = language && ` class="language-${escapeHtml(language)}"`;
    const text = children
      .map((node) => ('children' in node || node.kind !== 'newline' ? content([node]) : '\n'))
      .join('');
    return `<pre style="margin:1em 0;white-space:pre-wrap"><code${name}>${fenced ? text : `${text}\n`}</code></pre>\n`;
  };

  const element = (node: MarkdownElement): string => {
    switch (node.kind) {
      case 'paragraph':
        return `<p style="margin:1em 0">${content(node.children)}</p>\n`;
      case 'heading': {
        const margin = headingMargin[node.level];
        return `<h${node.level} style="margin:${margin} 0">${content(node.children)}</h${node.level}>\n`;
      }
      case 'blockquote': {
        const style = 'margin:0;padding:0 0 0 1em;border-left:2px solid #ccc';
        const html = blocks(node.children);
        return `<blockquote style="${style}">${html && `\n${html}`}</blockquote>\n`;
      }
      case 'list':
        return list(node);
      case 'table':
        return table(node);
      case 'codeBlock':
        return code(node);
      case 'rule':
        return '<hr>\n';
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
      case 'definition':
        return '';
      // Lists and tables render their own parts.
      case 'listItem':
      case 'tableRow':
      case 'tableCell':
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
