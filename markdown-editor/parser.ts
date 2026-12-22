import { parseInline } from './inline.ts';
import type { InlineNode } from './inline.ts';

/**
 * A lossless Markdown tree. Offsets are half-open UTF-16 ranges into `document.source`.
 *
 * The children of every element cover its range in order, without gaps or overlaps, so the leaves
 * of the document cover each input character exactly once.
 */
export interface MarkdownDocument {
  kind: 'document';
  source: string;
  from: 0;
  to: number;
  children: MarkdownNode[];
}

export type MarkdownNode = MarkdownElement | MarkdownLeaf;

/**
 * - `text`: content. `value` is present when the mail shows something other than the source.
 * - `softBreak`: a line ending inside a paragraph or heading. The mail shows a line break.
 * - `newline`: any other line ending. It is content only inside code.
 * - `space`: whitespace the mail drops, such as trailing spaces and table cell padding.
 * - `indent`: structural whitespace before content, such as list indentation or the space after `>`.
 * - `blank`: a blank line after its prefixes, including its line ending.
 * - `marker`: syntax belonging to the parent element. It can include a line ending.
 * - `quoteMarker`: one `>`. It can occur inside any descendant of the quote.
 * - `listMarker`: a bullet, or a number with its delimiter.
 */
export type LeafKind =
  | 'text'
  | 'softBreak'
  | 'newline'
  | 'space'
  | 'indent'
  | 'blank'
  | 'marker'
  | 'quoteMarker'
  | 'listMarker';

export interface MarkdownLeaf {
  kind: LeafKind;
  from: number;
  to: number;
  value?: string;
}

export type Align = '' | 'left' | 'center' | 'right';

interface ElementRange {
  from: number;
  to: number;
  children: MarkdownNode[];
}

type ElementOf<Kind extends string, Attributes = unknown> = ElementRange & {
  kind: Kind;
} & Attributes;

export type MarkdownElement =
  | ElementOf<'paragraph'>
  | ElementOf<'heading', { level: 1 | 2 | 3 | 4 | 5 | 6 }>
  | ElementOf<'blockquote'>
  | ElementOf<'list', { ordered: boolean; start: number; tight: boolean }>
  | ElementOf<'listItem', { number: number }>
  | ElementOf<'codeBlock', { fenced: boolean; info: string }>
  | ElementOf<'rule'>
  | ElementOf<'table', { align: Align[] }>
  | ElementOf<'tableRow', { header: boolean }>
  | ElementOf<'tableCell', { align: Align }>
  | ElementOf<'definition'>
  | ElementOf<'strong'>
  | ElementOf<'emphasis'>
  | ElementOf<'strikethrough'>
  | ElementOf<'code'>
  | ElementOf<'link', { form: 'inline' | 'reference' | 'autolink'; href: string; title: string }>
  | ElementOf<'escape'>
  | ElementOf<'hardBreak'>;

export function parse(source: string): MarkdownDocument {
  const blocks = new BlockParser(source);
  blocks.parse();
  return new TreeBuilder(source, blocks.leaves).build(blocks.root);
}

/** One line of a block's text. The line ending is `source.slice(to, end)`. */
interface Segment {
  from: number;
  to: number;
  end: number;
}

interface Block {
  kind: MarkdownElement['kind'] | 'document';
  from: number;
  to: number;
  children: Block[];
  segments: Segment[];
}

const lineEnding = /\r\n?|\n|$/g;

/**
 * Splits the source into blocks, line by line. Structural characters become `leaves` as they are
 * consumed. The text of a paragraph stays in its `segments` until every block is known.
 */
class BlockParser {
  leaves: MarkdownLeaf[] = [];
  root: Block;
  private source: string;
  private paragraph: Block | null = null;
  /** The end of the last leaf or segment taken from the current line. */
  private position = 0;

  constructor(source: string) {
    this.source = source;
    this.root = { kind: 'document', from: 0, to: source.length, children: [], segments: [] };
  }

  parse() {
    while (this.position < this.source.length) {
      lineEnding.lastIndex = this.position;
      const ending = lineEnding.exec(this.source)!;
      this.parseLine(ending.index, ending.index + ending[0].length);
    }
  }

  private parseLine(to: number, end: number) {
    const contentFrom = this.skipSpace(to);
    if (contentFrom === to) {
      this.paragraph = null;
      this.leaf('blank', end);
      return;
    }
    this.leaf('indent', contentFrom);
    if (!this.paragraph) {
      this.paragraph = { kind: 'paragraph', from: contentFrom, to, children: [], segments: [] };
      this.root.children.push(this.paragraph);
    }
    this.paragraph.segments.push({ from: contentFrom, to, end });
    this.paragraph.to = to;
    this.position = to;
    this.leaf('newline', end);
  }

  private skipSpace(to: number): number {
    let position = this.position;
    while (position < to && ' \t'.includes(this.source[position])) position++;
    return position;
  }

  private leaf(kind: LeafKind, to: number) {
    if (to > this.position) this.leaves.push({ kind, from: this.position, to });
    this.position = to;
  }
}

/** Joins the blocks, the structural leaves and the inline nodes into one tree. */
class TreeBuilder {
  private source: string;
  private leaves: MarkdownLeaf[];
  private next = 0;

  constructor(source: string, leaves: MarkdownLeaf[]) {
    this.source = source;
    this.leaves = leaves;
  }

  build(root: Block): MarkdownDocument {
    return {
      kind: 'document',
      source: this.source,
      from: 0,
      to: root.to,
      children: this.blockChildren(root),
    };
  }

  private blockChildren(block: Block): MarkdownNode[] {
    const nodes = block.segments.length ? this.inlineChildren(block.segments) : [];
    for (const child of block.children) {
      this.takeLeaves(child.from, nodes);
      const { kind, from, to } = child;
      nodes.push({ kind, from, to, children: this.blockChildren(child) } as MarkdownElement);
    }
    this.takeLeaves(block.to, nodes);
    return nodes;
  }

  private takeLeaves(to: number, nodes: MarkdownNode[]) {
    while (this.next < this.leaves.length && this.leaves[this.next].from < to) {
      nodes.push(this.leaves[this.next++]);
    }
  }

  private inlineChildren(segments: Segment[]): MarkdownNode[] {
    const last = segments.length - 1;
    const text = segments
      .map(
        ({ from, to, end }, index) =>
          this.source.slice(from, to) + (index < last && end > to ? '\n' : '')
      )
      .join('');
    let index = 0;
    let segmentStart = 0;

    /** Moves to the segment holding `offset` and yields the line prefix in front of it. */
    const enter = (offset: number, nodes: MarkdownNode[]) => {
      const { from, to, end } = segments[index];
      const length = to - from + (index < last && end > to ? 1 : 0);
      if (offset === segmentStart + length && index < last) {
        segmentStart += length;
        index++;
      }
      this.takeLeaves(segments[index].from, nodes);
    };

    const place = (node: InlineNode, nodes: MarkdownNode[]) => {
      enter(node.from, nodes);
      if (node.children) {
        const children: MarkdownNode[] = [];
        for (const child of node.children) place(child, children);
        const from = children[0].from;
        const to = children[children.length - 1].to;
        nodes.push({ kind: node.kind, from, to, ...node.attributes, children } as MarkdownElement);
        return;
      }
      let offset = node.from;
      while (offset < node.to) {
        enter(offset, nodes);
        const { from, to, end } = segments[index];
        const start = from + offset - segmentStart;
        if (start === to) {
          const kind = node.kind === 'text' ? 'newline' : (node.kind as LeafKind);
          nodes.push({ kind, from: to, to: end });
          this.next++;
          offset++;
        } else {
          const stop = Math.min(to, start + node.to - offset);
          const leaf: MarkdownLeaf = { kind: node.kind as LeafKind, from: start, to: stop };
          if (node.value !== undefined) leaf.value = node.value;
          nodes.push(leaf);
          offset += stop - start;
        }
      }
    };

    const nodes: MarkdownNode[] = [];
    for (const node of parseInline(text)) place(node, nodes);
    return nodes;
  }
}
