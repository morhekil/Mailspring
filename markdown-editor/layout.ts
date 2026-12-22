import type { MarkdownDocument, MarkdownElement, MarkdownLeaf, MarkdownNode } from './parser.ts';
import type { Range } from './reveal.ts';

/**
 * What the editor shows for a document. The texts of a layout, read in order, are the source:
 * syntax that is not shown is present and carries a class that hides it.
 */
export type LayoutNode = LayoutText | LayoutElement;

export interface LayoutText {
  text: string;
  from: number;
  dom?: Text;
}

export interface LayoutElement {
  tag: string;
  className: string;
  /** The offset of the first character inside the element. */
  from: number;
  children: LayoutNode[];
  /** The element gets the class `md-on` while the selection touches this range. */
  reveal?: Range;
  style?: string;
  dom?: HTMLElement;
}

export const isText = (node: LayoutNode): node is LayoutText => 'text' in node;

const inlineTags: Partial<Record<MarkdownNode['kind'], string>> = {
  strong: 'strong',
  emphasis: 'em',
  strikethrough: 's',
  code: 'code',
};

export function layout(document: MarkdownDocument): LayoutElement[] {
  return new Builder(document.source).document(document);
}

class Builder {
  private source: string;

  constructor(source: string) {
    this.source = source;
  }

  document({ children, to }: MarkdownDocument): LayoutElement[] {
    const blocks = this.blocks(children, []);
    const last = children[children.length - 1];
    const openCode = last?.kind === 'codeBlock';
    if (!last || (/[\r\n]$/.test(this.source) && !openCode)) blocks.push(this.blankLine(to, []));
    return blocks;
  }

  /**
   * Lays out the lines of a container. `line` is the syntax in front of the first block, which
   * has to be drawn inside that block to share its line.
   */
  private blocks(nodes: MarkdownNode[], line: LayoutNode[]): LayoutElement[] {
    const blocks: LayoutElement[] = [];
    for (const node of nodes) {
      const endsBlock = node.kind === 'newline' && !line.length;
      if (endsBlock) {
        blocks[blocks.length - 1].children.push(this.hidden(node));
      } else if (node.kind === 'quoteMarker' || node.kind === 'listMarker') {
        line.push(this.syntax(node, node));
      } else if (node.kind === 'indent') {
        line.push(this.hidden(node));
      } else {
        blocks.push('children' in node ? this.block(node, line) : this.leafLine(node, line));
        line = [];
      }
    }
    if (line.length) blocks.push(this.blankLine(line[0].from, line));
    return blocks;
  }

  private block(node: MarkdownElement, line: LayoutNode[]): LayoutElement {
    const from = line.length ? line[0].from : node.from;
    const container = (tag: string, className = '') =>
      element(tag, className, from, this.blocks(node.children, line));
    const content = (tag: string, className = '') =>
      element(tag, className, from, [...line, ...this.inline(node)]);
    switch (node.kind) {
      case 'blockquote':
        return container('blockquote');
      case 'list':
        return container(node.ordered ? 'ol' : 'ul', node.tight ? 'md-tight' : '');
      case 'listItem': {
        const marker = element('span', 'md-bullet', from, []);
        marker.style = `counter-set:list-item ${node.number}`;
        const isEmpty = !node.children.some((child) => 'children' in child);
        const blocks = this.blocks(node.children, line);
        if (isEmpty) blocks[0].className = 'md-line';
        return element('li', '', from, [marker, ...blocks]);
      }
      case 'table':
        return container('table');
      case 'tableRow':
        return content('tr');
      case 'heading':
        return content(`h${node.level}`);
      case 'codeBlock':
        return content('pre');
      case 'rule': {
        const rule = content('div', 'md-rule');
        rule.children.push(lineFiller(node.to));
        return rule;
      }
      case 'definition':
        return content('p', 'md-definition');
      default:
        return content('p');
    }
  }

  /** A blank line, or the row of dashes in a table. */
  private leafLine(node: MarkdownLeaf, line: LayoutNode[]): LayoutElement {
    const from = line.length ? line[0].from : node.from;
    if (node.kind === 'marker')
      return element('div', 'md-mark md-syntax', from, [...line, this.text(node)]);
    const ending = this.source.slice(node.from, node.to).search(/[\r\n]|$/);
    const spaces = { ...node, to: node.from + ending };
    if (ending) line.push(this.text(spaces));
    const blank = this.blankLine(from, line, spaces.to);
    if (spaces.to < node.to) blank.children.push(this.hidden({ ...node, from: spaces.to }));
    return blank;
  }

  private blankLine(from: number, line: LayoutNode[], cursor = this.end(line, from)) {
    const isLast = cursor === this.source.length;
    const className = isLast ? 'md-blank md-tail' : 'md-blank';
    return element('div', className, from, [...line, lineFiller(cursor)]);
  }

  private end(line: LayoutNode[], from: number): number {
    const last = line[line.length - 1];
    if (!last) return from;
    return isText(last) ? last.from + last.text.length : this.end(last.children, last.from);
  }

  private inline(parent: MarkdownElement): LayoutNode[] {
    const reveal = revealRange(parent);
    return parent.children.flatMap((node) => {
      switch (node.kind) {
        case 'marker':
          return this.syntax(node, reveal);
        case 'quoteMarker':
          return this.syntax(node, node);
        case 'indent':
          return this.hidden(node);
        case 'space':
          return parent.kind === 'tableRow' ? this.syntax(node, reveal) : this.text(node);
        case 'softBreak':
        case 'newline':
          return this.lineBreak(node);
        case 'tableCell': {
          const tag = parent.kind === 'tableRow' && parent.header ? 'th' : 'td';
          const cell = element(tag, '', node.from, this.inline(node));
          if (node.align) cell.style = `text-align:${node.align}`;
          return cell;
        }
        case 'link':
          return element('span', 'md-link', node.from, this.inline(node));
      }
      if (!('children' in node)) return this.text(node);
      return element(inlineTags[node.kind] ?? 'span', '', node.from, this.inline(node));
    });
  }

  /** Only `\n` breaks a line in the editor, so other line endings are hidden next to a `br`. */
  private lineBreak(node: MarkdownLeaf): LayoutNode[] {
    const text = this.text(node);
    return text.text === '\n' ? [text] : [this.hidden(node), lineFiller(node.to)];
  }

  /** Syntax without a range to reveal it is always shown. */
  private syntax(leaf: MarkdownLeaf, reveal: Range | null): LayoutElement {
    const className = reveal ? 'md-mark md-syntax' : 'md-mark';
    const syntax = element('span', className, leaf.from, [this.text(leaf)]);
    if (reveal) syntax.reveal = { from: reveal.from, to: reveal.to };
    return syntax;
  }

  private hidden(leaf: MarkdownLeaf): LayoutElement {
    return element('span', 'md-hidden', leaf.from, [this.text(leaf)]);
  }

  private text({ from, to }: MarkdownLeaf): LayoutText {
    return { text: this.source.slice(from, to), from };
  }
}

/**
 * The range that reveals an element's syntax. There is none for definitions, which the mail
 * omits, and for elements without text, which would disappear.
 */
function revealRange(node: MarkdownElement): Range | null {
  if (node.kind === 'definition') return null;
  if (node.kind === 'hardBreak') return { from: node.from, to: node.children[0].to };
  return node.kind === 'rule' || hasText(node) ? node : null;
}

const hasText = (node: MarkdownNode): boolean =>
  'children' in node ? node.children.some(hasText) : node.kind === 'text';

/** Gives a line without visible text its height and a place for the cursor. */
const lineFiller = (from: number) => element('br', '', from, []);

function element(
  tag: string,
  className: string,
  from: number,
  children: LayoutNode[]
): LayoutElement {
  return { tag, className, from, children };
}
