import { unescape } from './links.ts';
import { trimSpace } from './inline.ts';
import type { LeafKind, MarkdownElement, MarkdownLeaf } from './parser.ts';

/** One line of a block's text. The line ending is `source.slice(to, end)`. */
export interface Segment {
  from: number;
  to: number;
  end: number;
}

export interface Block {
  kind: MarkdownElement['kind'] | 'document';
  from: number;
  to: number;
  children: Block[];
  /** Text for the inline parser. */
  segments: Segment[];
  /** The element's own fields, copied to the published tree. */
  attributes?: Record<string, unknown>;
}

const lineEnding = /\r\n?|\n|$/g;
const headingMarker = /#{1,6}(?=[ \t\r\n]|$)/y;
const rule = /([*_-])(?:[ \t]*\1){2,}[ \t]*(?=[\r\n]|$)/y;
const openingFence = /(`{3,})([^`\r\n]*)(?=[\r\n]|$)|(~{3,})([^\r\n]*)/y;

/** Deeper indentation makes code, so nothing else starts there. */
const codeIndent = 4;
const tabWidth = 4;

interface Fence {
  block: Block;
  closing: RegExp;
  indent: number;
}

/**
 * Splits the source into blocks, line by line. Structural characters become `leaves` as they are
 * consumed. The text of a block stays in its `segments` until every block is known.
 */
export class BlockParser {
  readonly root: Block;
  readonly leaves: MarkdownLeaf[] = [];
  private source: string;
  private paragraph: Block | null = null;
  private fence: Fence | null = null;

  /** The current line's text ends at `lineTo`, and its line ending at `lineEnd`. */
  private lineTo = 0;
  private lineEnd = 0;
  /** The next character to read. */
  private position = 0;
  private column = 0;
  /** Columns left of the tab at `position` when structure used up only part of it. */
  private tabRest = 0;
  /** The end of the last leaf or segment. */
  private taken = 0;

  constructor(source: string) {
    this.source = source;
    this.root = { kind: 'document', from: 0, to: source.length, children: [], segments: [] };
  }

  parse() {
    while (this.lineEnd < this.source.length) {
      this.position = this.lineEnd;
      lineEnding.lastIndex = this.position;
      const ending = lineEnding.exec(this.source)!;
      this.lineTo = ending.index;
      this.lineEnd = ending.index + ending[0].length;
      this.column = 0;
      this.tabRest = 0;
      this.parseLine();
    }
  }

  private parseLine() {
    if (this.fence) return this.continueFence(this.fence);
    const indent = this.skipSpace();
    if (this.position === this.lineTo) {
      this.paragraph = null;
      this.take('blank', this.lineEnd);
      return;
    }
    if (this.startFence(indent)) return;
    if (!this.startHeading() && !this.startRule()) this.addParagraphLine();
    this.take('newline', this.lineEnd);
  }

  private addParagraphLine() {
    this.take('indent');
    this.paragraph ??= this.open('paragraph');
    this.takeSegment(this.paragraph, this.lineTo);
  }

  private startHeading(): boolean {
    const marker = this.match(headingMarker);
    if (!marker) return false;
    this.paragraph = null;
    const heading = this.open('heading', { level: marker.length });
    this.position += marker.length;
    this.skipSpace();
    this.take('marker');

    const textEnd = trimSpace(this.source, this.position, this.lineTo);
    let closing = textEnd;
    while (closing > this.position && this.source[closing - 1] === '#') closing--;
    const contentEnd = trimSpace(this.source, this.position, closing);
    const isClosed = closing < textEnd && (closing === this.position || contentEnd < closing);
    this.takeSegment(heading, isClosed ? contentEnd : textEnd);
    this.take(isClosed ? 'marker' : 'space', this.lineTo);
    heading.to = this.lineTo;
    return true;
  }

  private startRule(): boolean {
    if (!this.match(rule)) return false;
    this.paragraph = null;
    const block = this.open('rule');
    this.take('marker', this.lineTo);
    block.to = this.lineTo;
    return true;
  }

  private startFence(indent: number): boolean {
    openingFence.lastIndex = this.position;
    const match = openingFence.exec(this.source);
    if (!match) return false;
    const markers = match[1] ?? match[3];
    const info = unescape(match[2] ?? match[4]).trim();
    this.paragraph = null;
    const block = this.open('codeBlock', { fenced: true, info });
    const closing = new RegExp(`${markers[0]}{${markers.length},}[ \\t]*(?=[\\r\\n]|$)`, 'y');
    this.fence = { block, closing, indent };
    this.take('marker', this.lineEnd);
    block.to = this.lineEnd;
    return true;
  }

  private continueFence({ block, closing, indent }: Fence) {
    const { position, column, tabRest } = this;
    if (this.skipSpace() < codeIndent && this.match(closing)) {
      this.take('indent');
      this.take('marker', this.lineTo);
      block.to = this.lineTo;
      this.fence = null;
      this.take('newline', this.lineEnd);
      return;
    }
    this.position = position;
    this.column = column;
    this.tabRest = tabRest;
    this.skipSpace(indent);
    this.takeCodeLine();
    block.to = this.lineEnd;
  }

  private takeCodeLine() {
    this.take('indent');
    if (this.tabRest) {
      this.take('text', this.position + 1);
      this.leaves[this.leaves.length - 1].value = ' '.repeat(this.tabRest);
    }
    this.take('text', this.lineTo);
    this.take('newline', this.lineEnd);
  }

  private open(kind: Block['kind'], attributes?: Block['attributes']): Block {
    this.take('indent');
    const { position } = this;
    const block: Block = {
      kind,
      from: position,
      to: position,
      children: [],
      segments: [],
      attributes,
    };
    this.root.children.push(block);
    return block;
  }

  private match(pattern: RegExp): string | null {
    pattern.lastIndex = this.position;
    return pattern.exec(this.source)?.[0] ?? null;
  }

  /** Moves past at most `columns` columns of whitespace and returns the number passed. */
  private skipSpace(columns = Infinity): number {
    const start = this.column;
    const limit = start + columns;
    while (this.position < this.lineTo && this.column < limit) {
      const character = this.source[this.position];
      if (character !== ' ' && character !== '\t') break;
      const next =
        character === ' ' ? this.column + 1 : this.column - (this.column % tabWidth) + tabWidth;
      this.column = Math.min(next, limit);
      this.tabRest = next - this.column;
      if (!this.tabRest) this.position++;
    }
    return this.column - start;
  }

  private take(kind: LeafKind, to = this.position) {
    if (to > this.taken) this.leaves.push({ kind, from: this.taken, to });
    this.position = this.taken = to;
  }

  private takeSegment(block: Block, to: number) {
    block.segments.push({ from: this.position, to, end: to === this.lineTo ? this.lineEnd : to });
    block.to = to;
    this.position = this.taken = to;
  }
}
