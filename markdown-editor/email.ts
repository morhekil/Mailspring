import type {
  Align,
  MarkdownDocument,
  MarkdownElement,
  MarkdownLeaf,
  MarkdownNode,
} from './parser.ts';

/**
 * Only blank lines separate blocks, so each adds the same height. Every block says that it has no
 * margin, because mail clients give bare elements their own.
 */
const noMargin = 'margin:0';

// Mail clients drop an element without content, but not a line break.
const emptyLine = '<div><br></div>\n';

type ProseCache = {
  previous: Map<string, string>;
  current: Map<string, string>;
};

/** Reuses rendered prose from the previous edit in one draft session. */
export function createEmailRenderer() {
  let previous = new Map<string, string>();
  return (document: MarkdownDocument) => {
    const current = new Map<string, string>();
    const html = render(document, { previous, current });
    previous = current;
    return html;
  };
}

/** Renders the HTML fragment a writer sends. The host adds its wrapper, signature and quote. */
export function renderEmail(document: MarkdownDocument): string {
  return render(document);
}

function render(document: MarkdownDocument, cache?: ProseCache): string {
  const { source } = document;
  const endsInLineEnding = /[\r\n]$/.test(source);

  const blocks = (nodes: MarkdownNode[], topLevel = false): string => {
    let html = '';
    for (const node of withEmptyLines(nodes)) {
      html += typeof node === 'string' ? node : element(node, topLevel);
    }
    return html;
  };

  const content = (nodes: MarkdownNode[]): string => {
    let html = '';
    for (const node of nodes) html += 'children' in node ? element(node) : leaf(node);
    return html;
  };

  const leaf = ({ kind, from, to, value }: MarkdownLeaf): string => {
    if (kind === 'text') return escapeHtml(value ?? source.slice(from, to));
    if (kind === 'softBreak') return '<br>\n';
    return kind === 'newline' ? ' ' : '';
  };

  const list = (node: MarkdownElement & { kind: 'list' }): string => {
    const tag = node.ordered ? 'ol' : 'ul';
    const start = node.ordered && node.start !== 1 ? ` start="${node.start}"` : '';
    const items: string[] = [];
    for (const child of withEmptyLines(node.children)) {
      // A list can only hold items, so an empty line between two belongs to the first. If that has
      // no text, the line break keeps the line that its marker is on.
      if (typeof child === 'string') items.push((items.pop() || '<br>\n') + child);
      else if (child.kind === 'listItem') items.push(itemContent(child, node.tight));
    }
    const html = items.map((item) => `<li>${item}</li>\n`).join('');
    return `<${tag}${start} style="${noMargin}">\n${html}</${tag}>\n`;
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
    return `<pre style="${noMargin};white-space:pre-wrap"><code${name}>${text}${lastEnding}</code></pre>\n`;
  };

  const element = (node: MarkdownElement, topLevel = false): string => {
    switch (node.kind) {
      case 'paragraph':
      case 'heading': {
        const tag = node.kind === 'paragraph' ? 'p' : `h${node.level}`;
        const text = topLevel && cache ? source.slice(node.from, node.to) : '';
        // A reference can resolve differently after an edit elsewhere in the draft.
        const key = text && !text.includes('[') ? `${tag}\0${text}` : '';
        const html =
          (key && cache?.previous.get(key)) ||
          `<${tag} style="${noMargin}">${content(node.children)}</${tag}>\n`;
        if (key) cache?.current.set(key, html);
        return html;
      }
      case 'blockquote': {
        const style = `${noMargin};padding:0 0 0 1em;border-left:2px solid #ccc`;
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
  return blocks(endsInEmptyLine ? [...children, { kind: 'blank', from: to, to }] : children, true);
}

/**
 * The blocks of a container, and the HTML of each blank line. The line that a list item's marker is
 * on is not one.
 */
function withEmptyLines(nodes: MarkdownNode[], isListItem = false): (MarkdownElement | string)[] {
  const shown: (MarkdownElement | string)[] = [];
  let isMarkerLine = isListItem;
  const endBlankLine = () => {
    if (!isMarkerLine) shown.push(emptyLine);
    isMarkerLine = false;
  };
  let hasPrefix = false;
  for (const node of nodes) {
    if ('children' in node) {
      // The email leaves out definitions, so the line that separates one from the text goes too.
      if (node.kind === 'definition' && shown.at(-1) === emptyLine) shown.pop();
      shown.push(node);
      isMarkerLine = false;
      hasPrefix = false;
    } else if (/^(quoteMarker|listMarker|indent)$/.test(node.kind)) hasPrefix = true;
    else {
      // Without a prefix, a line ending belongs to the block in front of it.
      if (hasPrefix || node.kind === 'blank') endBlankLine();
      hasPrefix = false;
    }
  }
  if (hasPrefix) endBlankLine();
  return shown;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
