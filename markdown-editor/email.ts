import type {
  Align,
  MarkdownDocument,
  MarkdownElement,
  MarkdownLeaf,
  MarkdownNode,
} from './parser.ts';

// Mail clients restyle bare elements, so every block carries its own spacing.
const headingMargin = { 1: '.67em', 2: '.83em', 3: '1em', 4: '1.33em', 5: '1.67em', 6: '2.33em' };

// Mail clients drop an element without content, but not a line break.
const emptyLine = '<div><br></div>\n';
/**
 * Has the margin of a paragraph. It follows a block, because tables and rules have less space below
 * them than others, or stands where a paragraph would in a container without text.
 */
const spacedEmptyLine = '<div style="margin-top:1em"><br></div>\n';

/** Renders the HTML fragment a writer sends. The host adds its wrapper, signature and quote. */
export function renderEmail(document: MarkdownDocument): string {
  const { source } = document;
  const endsInLineEnding = /[\r\n]$/.test(source);

  const blocks = (nodes: MarkdownNode[]): string =>
    withEmptyLines(nodes)
      .map((node) => (typeof node === 'string' ? node : element(node)))
      .join('');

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
    const items: string[] = [];
    for (const child of withEmptyLines(node.children)) {
      // A list can only hold items, so an empty line between two belongs to the first. If that has
      // no text, the line break keeps the line that its marker is on.
      if (typeof child === 'string') items.push((items.pop() || '<br>\n') + child);
      else if (child.kind === 'listItem') items.push(itemContent(child, node.tight));
    }
    listDepth--;
    const html = items.map((item) => `<li>${item}</li>\n`).join('');
    return `<${tag}${start} style="margin:${margin}">\n${html}</${tag}>\n`;
  };

  /** The paragraphs of a tight list have no element of their own. */
  const itemContent = (item: MarkdownElement, tight: boolean): string => {
    let html = '';
    for (const node of withEmptyLines(item.children, true)) {
      const isBlock = typeof node === 'object';
      if (isBlock && node.kind === 'definition') continue;
      if (isBlock && node.kind === 'paragraph' && tight) html += content(node.children);
      else html += (html.endsWith('\n') ? '' : '\n') + (isBlock ? element(node) : node);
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

  const code = (node: MarkdownElement & { kind: 'codeBlock' }): string => {
    const { info, fenced, children } = node;
    const [language] = info.split(/\s/);
    const name = language && ` class="language-${escapeHtml(language)}"`;
    const text = children
      .map((node) => ('children' in node || node.kind !== 'newline' ? content([node]) : '\n'))
      .join('');
    // Without a closing fence, the block can end in an empty line. A line ending at the end of `pre`
    // only ends its line, so it takes one more to show that one.
    const isLast = node === document.children.at(-1) && endsInLineEnding;
    const endsInEmptyLine = isLast || /^(quoteMarker|indent)$/.test(children.at(-1)!.kind);
    const lastEnding = !fenced || endsInEmptyLine ? '\n' : '';
    return `<pre style="margin:1em 0;white-space:pre-wrap"><code${name}>${text}${lastEnding}</code></pre>\n`;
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

  const { children, to } = document;
  const endsInEmptyLine = endsInLineEnding && children.at(-1)?.kind !== 'codeBlock';
  return blocks(endsInEmptyLine ? [...children, { kind: 'blank', from: to, to }] : children);
}

/**
 * The blocks of a container, and the HTML of each blank line that shows as an empty one. The first
 * blank line between two blocks does not, because their margins separate them already. Neither does
 * the line that a list item's marker is on.
 */
function withEmptyLines(nodes: MarkdownNode[], isListItem = false): (MarkdownElement | string)[] {
  const shown: (MarkdownElement | string)[] = [];
  const addEmptyLine = () =>
    shown.push(typeof shown.at(-1) === 'object' ? spacedEmptyLine : emptyLine);
  let isSeparator = isListItem;
  const endBlankLine = () => {
    if (!isSeparator) addEmptyLine();
    isSeparator = false;
  };
  let hasPrefix = false;
  for (const node of nodes) {
    if ('children' in node) {
      shown.push(node);
      isSeparator = true;
      hasPrefix = false;
    } else if (/^(quoteMarker|listMarker|indent)$/.test(node.kind)) hasPrefix = true;
    else {
      // Without a prefix, a line ending belongs to the block in front of it.
      if (hasPrefix || node.kind === 'blank') endBlankLine();
      hasPrefix = false;
    }
  }
  if (hasPrefix) endBlankLine();
  const hasBlock = shown.some((node) => typeof node === 'object');
  // At the end, the first blank line after the last block separates it from nothing.
  if (hasBlock && !isSeparator) addEmptyLine();
  if (!hasBlock && shown.length) shown[shown.length - 1] = spacedEmptyLine;
  return shown;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
