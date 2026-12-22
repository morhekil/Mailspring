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

/**
 * Splits the source into blocks, line by line. Structural characters become `leaves` as they are
 * consumed. The text of a block stays in its `segments` until every block is known.
 */
export class BlockParser {
  readonly root: Block;
  readonly leaves: MarkdownLeaf[] = [];
  private source: string;
  private paragraph: Block | null = null;

  /** The current line's text ends at `lineTo`, and its line ending at `lineEnd`. */
  private lineTo = 0;
  private lineEnd = 0;
  /** The next character to read. */
  private position = 0;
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
      this.parseLine();
    }
  }

  private parseLine() {
    this.skipSpace();
    if (this.position === this.lineTo) {
      this.paragraph = null;
      this.take('blank', this.lineEnd);
      return;
    }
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

  private skipSpace() {
    while (this.position < this.lineTo && ' \t'.includes(this.source[this.position]))
      this.position++;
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
