import type { MarkdownDocument, MarkdownElement, MarkdownLeaf, MarkdownNode } from './parser.ts';
import type { Range, Reveal } from './reveal.ts';

/**
 * What the editor shows for a document. The texts of a layout, read in order, are the source:
 * syntax that is not shown is present and carries a class that hides it.
 *
 * - `md-hidden` is structure that never shows, such as the line ending after a paragraph.
 * - `md-syntax` shows while the element also has `md-on`.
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
  /** The element has the class `md-on` while the selection reveals this range. */
  reveal?: Reveal;
  style?: string;
  dom?: HTMLElement;
  /** How far a top-level block has moved since its layout. The offsets inside it are that much off. */
  moved?: number;
}

export interface Layout {
  document: MarkdownDocument;
  blocks: LayoutElement[];
}

export const isText = (node: LayoutNode): node is LayoutText => 'text' in node;

export function layout(document: MarkdownDocument): LayoutElement[] {
  return new Builder(document.source).document(document);
}

/**
 * The same blocks as `layout(document)`, taking over the ones before and after the change from a
 * previous layout, which must not be used again.
 */
export function relayout(document: MarkdownDocument, previous: Layout): LayoutElement[] {
  const { blocks } = previous;
  const by = document.to - previous.document.to;
  const change = changedRange(previous.document, document);
  const start = blocks.findLastIndex(({ from }) => from <= change.from);
  // The block after the change is laid out again, because a prefix can join it.
  const end = blocks.findIndex(({ from }) => from >= change.to) + 1 || blocks.length;

  const { from } = blocks[start];
  const to = end < blocks.length ? blocks[end].from + by : Infinity;
  const children = document.children.filter((node) => node.from >= from && node.from < to);
  const builder = new Builder(document.source);
  const changed =
    end < blocks.length ? builder.blocks(children) : builder.document({ ...document, children });
  const after = blocks.slice(end);
  for (const block of after) {
    block.from += by;
    block.moved = (block.moved ?? 0) + by;
  }
  return [...blocks.slice(0, start), ...changed, ...after];
}

/** The part of `before` whose top-level nodes are not in `after`. */
function changedRange(before: MarkdownDocument, after: MarkdownDocument): Range {
  const by = after.to - before.to;
  const shared = Math.min(before.to, after.to);
  let from = 0;
  while (from < shared && before.source.charCodeAt(from) === after.source.charCodeAt(from)) from++;
  let to = before.to;
  while (
    to > before.to - shared + from &&
    before.source.charCodeAt(to - 1) === after.source.charCodeAt(to + by - 1)
  )
    to--;
  const count = Math.min(before.children.length, after.children.length);
  let start = 0;
  while (start < count) {
    const node = before.children[start];
    if (node.to > from || !isSame(node, after.children[start], 0)) break;
    start++;
  }
  let end = 0;
  while (end < count - start) {
    const node = before.children[before.children.length - 1 - end];
    if (node.from < to || !isSame(node, after.children[after.children.length - 1 - end], by)) break;
    end++;
  }
  return {
    from: start ? before.children[start - 1].to : 0,
    to: end ? before.children[before.children.length - end].from : before.to,
  };
}

/** Compares nodes with the same source, which a link definition elsewhere can still change. */
function isSame(a: MarkdownNode, b: MarkdownNode, by: number): boolean {
  if (a.kind !== b.kind || a.from + by !== b.from || a.to + by !== b.to) return false;
  if (!('children' in a) || !('children' in b)) return true;
  if (a.children.length !== b.children.length) return false;
  for (let i = 0; i < a.children.length; i++)
    if (!isSame(a.children[i], b.children[i], by)) return false;
  return true;
}

const inlineTags: Partial<Record<MarkdownNode['kind'], string>> = {
  strong: 'strong',
  emphasis: 'em',
  strikethrough: 's',
  code: 'code',
};

/** The blocks that Unicode reserves for right-to-left scripts, such as Hebrew and Arabic. */
const rightToLeft =
  /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

class Builder {
  private source: string;
  /** What reveals the source of the table being laid out. */
  private table: Reveal | null = null;
  /** The code block that the draft's empty last line belongs to, because nothing closes it. */
  private openCode: MarkdownNode | null = null;

  constructor(source: string) {
    this.source = source;
  }

  document({ children, to }: MarkdownDocument): LayoutElement[] {
    const endsInEmptyLine = !this.source || /[\r\n]$/.test(this.source);
    const last = children[children.length - 1];
    if (endsInEmptyLine && last?.kind === 'codeBlock') this.openCode = last;
    const blocks = this.blocks(children);
    if (endsInEmptyLine && !this.openCode) blocks.push(this.blankLine(to, [], to));
    return blocks;
  }

  /**
   * Lays out the lines of a container. `line` is the syntax in front of the first block, which
   * has to be drawn inside that block to share its line.
   */
  blocks(nodes: MarkdownNode[], line: LayoutNode[] = []): LayoutElement[] {
    const blocks: LayoutElement[] = [];
    for (const node of nodes) {
      if (node.kind === 'quoteMarker' || node.kind === 'listMarker' || node.kind === 'indent') {
        this.addPrefix(line, node);
      } else if (node.kind === 'newline' && !line.length) {
        blocks[blocks.length - 1].children.push(this.hidden(node));
      } else {
        const from = line.length ? line[0].from : node.from;
        if ('children' in node) blocks.push(this.block(node, line, from));
        else if (node.kind === 'marker') blocks.push(this.delimiterRow(node, line, from));
        else blocks.push(this.blankSource(node, line, from));
        line = [];
      }
    }
    if (line.length) blocks.push(this.blankLine(line[0].from, line, end(line)));
    return blocks;
  }

  private block(node: MarkdownElement, line: LayoutNode[], from: number): LayoutElement {
    const container = (tag: string, className = '') =>
      element(tag, className, from, this.blocks(node.children, line));
    const content = (tag: string, className = '') =>
      element(tag, className, from, [...line, ...this.inline(node)]);
    switch (node.kind) {
      case 'blockquote':
        return { ...container('blockquote'), style: this.direction(node) };
      case 'list':
        return { ...container(node.ordered ? 'ol' : 'ul'), style: this.direction(node) };
      case 'listItem':
        return this.listItem(node, line, from);
      case 'table': {
        this.table = revealRange(node);
        const table = container('table', this.table ? '' : 'md-on');
        if (this.table) table.reveal = this.table;
        return table;
      }
      case 'tableRow':
        return content('tr');
      case 'heading':
        return content(`h${node.level}`);
      case 'codeBlock': {
        const code = content('pre');
        // The last line can also have only the markers of the quote or list around the block.
        const { kind } = node.children[node.children.length - 1];
        if (node === this.openCode || kind === 'quoteMarker' || kind === 'indent')
          code.children.push(filler(node.to));
        return code;
      }
      case 'rule': {
        const rule = content('div', 'md-rule');
        rule.reveal = range(node);
        rule.children.push(filler(node.to));
        return rule;
      }
      case 'definition':
        return content('p', 'md-definition');
      default:
        return content('p');
    }
  }

  /** Puts a quote's border and a list's markers on the side where its first letter belongs. */
  private direction(node: MarkdownElement): string | undefined {
    const letter = this.firstLetter(node);
    return letter && `direction:${rightToLeft.test(letter) ? 'rtl' : 'ltr'}`;
  }

  private firstLetter(node: MarkdownNode): string | undefined {
    if (!('children' in node))
      return node.kind === 'text' ? this.text(node).text.match(/\p{L}/u)?.[0] : undefined;
    for (const child of node.children) {
      const letter = this.firstLetter(child);
      if (letter) return letter;
    }
  }

  private listItem(
    node: MarkdownElement & { kind: 'listItem' },
    line: LayoutNode[],
    from: number
  ): LayoutElement {
    const marker = node.children[0];
    const ordered = /[.)]/.test(this.source[marker.to - 1]);
    const classes = ordered ? 'md-bullet' : 'md-bullet md-bullet-unordered';
    const bullet = element('span', classes, from, []);
    bullet.style = `counter-set:list-item ${node.number}`;
    bullet.reveal = { ...range(marker), cursorOnly: true };
    const blocks = this.blocks(node.children, line);
    if (!node.children.some((child) => 'children' in child)) blocks[0].className = 'md-line';
    return element('li', '', from, [bullet, ...blocks]);
  }

  /** The row of dashes under a table's header. */
  private delimiterRow(node: MarkdownLeaf, line: LayoutNode[], from: number): LayoutElement {
    const row = this.syntax(node, this.table);
    return { ...row, tag: 'div', from, children: [...line, ...row.children] };
  }

  private blankSource(node: MarkdownLeaf, line: LayoutNode[], from: number): LayoutElement {
    const { source } = this;
    const cursor = node.from + source.slice(node.from, node.to).search(/[\r\n]|$/);
    // Only quote markers can be in front, and the first space behind them belongs to them.
    const start = line.length ? Math.min(node.from + 1, cursor) : node.from;
    if (start > node.from) line.push(this.hidden({ ...node, to: start }));
    if (cursor > start) line.push(this.text({ ...node, from: start, to: cursor }));
    const blank = this.blankLine(from, line, cursor);
    if (cursor < node.to) blank.children.push(this.hidden({ ...node, from: cursor }));
    return blank;
  }

  private blankLine(from: number, line: LayoutNode[], cursor: number): LayoutElement {
    return element('div', 'md-blank', from, [...line, filler(cursor)]);
  }

  private inline(parent: MarkdownElement): LayoutNode[] {
    const inTable = parent.kind === 'tableRow' || parent.kind === 'tableCell';
    const reveal = inTable ? this.table : revealRange(parent);
    if (reveal && parent === this.openCode) reveal.to = parent.to;
    // Chromium skips trailing empty lines on Up unless the last one has a caret stop.
    const lastCodeBreak =
      parent.kind === 'codeBlock' && parent.children.at(-1)?.kind === 'marker'
        ? parent.children.findLastIndex(({ kind }) => kind === 'newline')
        : -1;
    const beforeLastCodeBreak =
      lastCodeBreak > 0
        ? parent.children.findLast(
            ({ kind }, i) => i < lastCodeBreak && kind !== 'quoteMarker' && kind !== 'indent'
          )
        : undefined;
    const blankCodeBreak =
      beforeLastCodeBreak?.kind === 'newline' ? parent.children[lastCodeBreak] : undefined;
    const nodes: LayoutNode[] = [];
    for (const node of parent.children) {
      switch (node.kind) {
        case 'quoteMarker':
        case 'indent':
          this.addPrefix(nodes, node);
          break;
        case 'marker':
          nodes.push(this.syntax(node, reveal));
          break;
        case 'space':
          nodes.push(parent.kind === 'tableRow' ? this.syntax(node, reveal) : this.text(node));
          break;
        case 'softBreak':
        case 'newline':
          if (node === blankCodeBreak) nodes.push(filler(node.from), this.hidden(node));
          else nodes.push(...this.lineBreak(node));
          break;
        case 'tableCell': {
          const isHeader = parent.kind === 'tableRow' && parent.header;
          const cell = element(isHeader ? 'th' : 'td', '', node.from, this.inline(node));
          if (node.align) cell.style = `text-align:${node.align}`;
          nodes.push(cell);
          break;
        }
        case 'link':
          nodes.push(element('span', 'md-link', node.from, this.inline(node)));
          break;
        default:
          nodes.push(
            'children' in node
              ? element(inlineTags[node.kind] ?? 'span', '', node.from, this.inline(node))
              : this.text(node)
          );
      }
    }
    return nodes;
  }

  /**
   * Adds syntax from the start of a line. The borders stand for the quote markers, which never show.
   * The space after a list marker shows and hides with it.
   */
  private addPrefix(line: LayoutNode[], leaf: MarkdownLeaf) {
    const last = line[line.length - 1];
    if (leaf.kind === 'listMarker') {
      const marker = this.syntax(leaf, { ...range(leaf), cursorOnly: true });
      marker.className += ' md-prefix';
      line.push(marker);
    } else if (leaf.kind === 'indent' && last && !isText(last) && last.reveal?.cursorOnly) {
      last.children.push(this.text(leaf));
    } else line.push(this.hidden(leaf));
  }

  /** Only `\n` breaks a line in the editor, so other line endings are hidden next to a `br`. */
  private lineBreak(node: MarkdownLeaf): LayoutNode[] {
    const text = this.text(node);
    return text.text === '\n' ? [text] : [filler(node.from), this.hidden(node)];
  }

  /** Syntax that nothing reveals is always shown. */
  private syntax(leaf: MarkdownLeaf, reveal: Reveal | null): LayoutElement {
    const className = reveal ? 'md-mark md-syntax' : 'md-mark';
    const syntax = element('span', className, leaf.from, [this.text(leaf)]);
    if (reveal) syntax.reveal = reveal;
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
function revealRange(node: MarkdownElement): Reveal | null {
  if (node.kind === 'definition' || !hasText(node)) return null;
  return range(node);
}

const hasText = (node: MarkdownNode): boolean =>
  'children' in node
    ? node.kind === 'rule' || node.kind === 'hardBreak' || node.children.some(hasText)
    : node.kind === 'text';

/** An element without the line ending it finishes with, which the next line starts after. */
function range(node: MarkdownNode): Reveal {
  const last = 'children' in node ? node.children[node.children.length - 1] : null;
  return { from: node.from, to: last?.kind === 'newline' ? last.from : node.to };
}

function end(nodes: LayoutNode[]): number {
  const last = nodes[nodes.length - 1];
  return isText(last) ? last.from + last.text.length : end(last.children);
}

/** Gives a line without visible text its height and a place for the cursor. */
const filler = (from: number) => element('br', '', from, []);

function element(
  tag: string,
  className: string,
  from: number,
  children: LayoutNode[]
): LayoutElement {
  return { tag, className, from, children };
}
