import { References, parseDefinition, unescape } from './links.ts';
import { blockText, createBlock } from './blocks.ts';
import type { Block } from './blocks.ts';
import { trimSpace } from './inline.ts';
import { readAlignments, readRow } from './tables.ts';
import type { Align, LeafKind, MarkdownLeaf } from './parser.ts';

const lineEnding = /\r\n?|\n|$/g;
const headingMarker = /#{1,6}(?=[ \t\r\n]|$)/y;
const rule = /([*_-])(?:[ \t]*\1){2,}[ \t]*(?=[\r\n]|$)/y;
const headingUnderline = /(?:=+|-+)[ \t]*(?=[\r\n]|$)/y;
const listMarker = /(?:[*+-]|(\d{1,9})[.)])(?=[ \t\r\n]|$)/y;
const openingFence = /(`{3,})([^`\r\n]*)(?=[\r\n]|$)|(~{3,})([^\r\n]*)/y;

/** Deeper indentation makes code, so nothing else starts there. */
const codeIndent = 4;
const tabWidth = 4;

/** Keeps recursion over the tree within the stack and the work per line bounded. */
const maximumDepth = 100;

/** Keeps a wide header above many short rows from filling the mail with empty cells. */
const maximumMissingCells = 100_000;

interface Cursor {
  position: number;
  column: number;
  tabRest: number;
}

interface Fence {
  block: Block;
  closing: RegExp;
  indent: number;
}

interface IndentedCode {
  block: Block;
  /** Blank lines that belong to the code only if more code follows them. */
  blanks: { leafIndex: number; codeLeaves: MarkdownLeaf[] }[];
}

/**
 * Splits the source into blocks, line by line. Structural characters become `leaves` as they are
 * consumed. The text of a block stays in its `segments` until every block is known.
 */
export class BlockParser {
  readonly root: Block;
  readonly leaves: MarkdownLeaf[] = [];
  readonly references: References;
  private source: string;
  /** The blocks a new block nests in, outermost first. */
  private containers: Block[];
  /** How many containers the current line continues or starts. */
  private continued = 1;
  /** Containers from this index on have a blank line above the current line. */
  private blankAbove = Infinity;
  private paragraph: Block | null = null;
  private fence: Fence | null = null;
  private indentedCode: IndentedCode | null = null;
  private table: Block | null = null;
  /** Whether the last line of the open paragraph can be the header row of a table. */
  private hasHeaderLine = false;
  /** Cells the mail adds to short rows. */
  private missingCells = 0;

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
    this.root = createBlock('document', 0);
    this.root.to = source.length;
    this.containers = [this.root];
    this.references = new References(source);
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
    this.closeBlocks();
  }

  private parseLine() {
    this.continueContainers();
    if (this.leavesQuotedText()) this.closeBlocks();
    if (this.continued === this.containers.length) {
      if (this.fence) return this.continueFence(this.fence);
      if (this.indentedCode && this.continueIndentedCode(this.indentedCode)) return;
    }

    let start = this.cursor();
    let indent = this.skipSpace();
    if (this.canStartBlock(indent) && (this.startTable() || this.underlineHeading())) return;
    let startsContainer = false;
    while (this.canStartBlock(indent) && (this.startQuote() || this.startListItem(indent))) {
      startsContainer = true;
      start = this.cursor();
      indent = this.skipSpace();
    }

    if (this.position === this.lineTo) return this.takeEmptyLine(startsContainer);
    if (indent >= codeIndent && !this.paragraph) {
      this.restore(start);
      return this.startIndentedCode();
    }
    const canStartBlock = this.canStartBlock(indent);
    if (canStartBlock && this.startFence(indent)) return;
    const startsLeaf = canStartBlock && (this.startHeading() || this.startRule());
    if (!startsLeaf && !this.addRow()) this.addParagraphLine(indent);
    this.takeLineEnd();
  }

  /** Rules out ordinary text by its first character, before any pattern is tried. */
  private canStartBlock(indent: number): boolean {
    return (
      indent < codeIndent && '#>*+-_=`~|:0123456789'.includes(this.source.charAt(this.position))
    );
  }

  private takeEmptyLine(startsContainer: boolean) {
    this.closeBlocks();
    if (startsContainer) {
      this.take('indent');
      this.extend(this.containers);
      this.takeLineEnd();
    } else {
      this.take('blank', this.lineEnd);
      this.endBlankLine();
    }
  }

  private takeLineEnd() {
    this.blankAbove = Infinity;
    this.take('newline', this.lineEnd);
  }

  /** Reads the prefixes of the containers this line continues. */
  private continueContainers() {
    this.continued = 1;
    while (this.continued < this.containers.length) {
      const container = this.containers[this.continued];
      if (container.kind === 'blockquote' && !this.continueQuote()) return;
      if (container.kind === 'listItem' && !this.continueListItem(container)) return;
      this.continued++;
    }
  }

  /**
   * Whether the line ends the open text because of a quote. Unlike in CommonMark, a line has to have
   * the markers of its quotes, and in a quote also the indentation of its list items. So the depth
   * that a writer sees is the one that a reader gets.
   */
  private leavesQuotedText(): boolean {
    return (
      this.continued < this.containers.length &&
      this.containers.some(({ kind }) => kind === 'blockquote')
    );
  }

  private continueQuote(): boolean {
    const start = this.cursor();
    if (this.skipSpace() < codeIndent && this.source[this.position] === '>') {
      this.takeQuoteMarker();
      this.extend(this.containers.slice(1, this.continued + 1));
      return true;
    }
    this.restore(start);
    return false;
  }

  private continueListItem(item: Block): boolean {
    const start = this.cursor();
    const indent = this.skipSpace();
    const isBlank = this.position === this.lineTo;
    this.restore(start);
    if (isBlank ? !item.children.length : indent < item.contentIndent!) return false;
    this.skipSpace(item.contentIndent);
    return true;
  }

  /** A blank line is outside every list, unless a quote around the list has its marker there. */
  private endBlankLine() {
    const quote = this.containers.findLastIndex((container) => container.kind === 'blockquote');
    this.blankAbove = quote;
    if (quote > 0) this.extend(this.containers.slice(1, quote + 1));
  }

  /** Closes the open text and the containers that this line does not continue. */
  private closeBlocks() {
    this.takeDefinitions();
    this.containers.length = this.continued;
    this.paragraph = null;
    this.fence = null;
    this.indentedCode = null;
    this.table = null;
  }

  /** The children of the innermost open container. */
  private siblings(): Block[] {
    return this.containers[this.containers.length - 1].children;
  }

  /** Moves link definitions from the start of the open paragraph into blocks of their own. */
  private takeDefinitions() {
    const { paragraph } = this;
    if (paragraph?.kind !== 'paragraph' || !paragraph.segments.length) return;
    if (this.source[paragraph.from] !== '[') return;
    const text = blockText(this.source, paragraph.segments);
    const siblings = this.siblings();
    siblings.pop();
    let position = 0;
    let definition;
    while (position < text.length && (definition = parseDefinition(text, position))) {
      const lines = text.slice(position, definition.end - 1).split('\n').length;
      const block = createBlock('definition', paragraph.from);
      block.segments = paragraph.segments.splice(0, lines);
      block.to = block.segments[lines - 1].to;
      siblings.push(block);
      this.references.define(definition.label, definition.target);
      position = definition.end;
      if (paragraph.segments.length) paragraph.from = paragraph.segments[0].from;
    }
    if (paragraph.segments.length) siblings.push(paragraph);
    else this.paragraph = null;
  }

  private startQuote(): boolean {
    if (this.source[this.position] !== '>' || this.isTooDeep()) return false;
    this.containers.push(this.open('blockquote'));
    this.continued++;
    this.takeQuoteMarker();
    this.extend(this.containers);
    return true;
  }

  private startListItem(indent: number): boolean {
    if (this.isTooDeep()) return false;
    const start = this.cursor();
    const marker = this.match(rule) ? null : this.readListMarker();
    const contentStart = this.cursor();
    this.restore(start);
    if (!marker) return false;

    const { delimiter, ordered, number } = marker;
    let list = this.containers[this.continued - 1];
    if (list.kind !== 'list' || list.delimiter !== delimiter) {
      list = this.open('list', { ordered, start: number, tight: true });
      list.delimiter = delimiter;
      this.containers.push(list);
      this.continued++;
    }
    const first = list.attributes!.start as number;
    const item = this.open('listItem', { number: first + list.children.length });
    item.contentIndent = indent + marker.width;
    this.containers.push(item);
    this.continued++;
    this.take('listMarker', marker.end);
    this.restore(contentStart);
    this.extend(this.containers);
    return true;
  }

  /** Reads a marker and its padding, unless the line has to stay in the open paragraph. */
  private readListMarker() {
    listMarker.lastIndex = this.position;
    const match = listMarker.exec(this.source);
    if (!match) return null;
    const [text, digits] = match;
    this.position += text.length;
    this.column += text.length;
    const markerEnd = this.cursor();
    let padding = this.skipSpace();
    const isEmpty = this.position === this.lineTo;
    if (isEmpty) {
      padding = 1;
    } else if (padding > codeIndent) {
      // The item starts with indented code, after one column of padding.
      this.restore(markerEnd);
      padding = this.skipSpace(1);
    }
    const number = digits ? Number(digits) : 1;
    const isInParagraph = this.paragraph && this.continued === this.containers.length;
    if (isInParagraph && (isEmpty || number !== 1)) return null;
    return {
      delimiter: text[text.length - 1],
      ordered: !!digits,
      number,
      end: markerEnd.position,
      width: text.length + padding,
    };
  }

  private isTooDeep(): boolean {
    return this.containers.length >= maximumDepth;
  }

  private takeQuoteMarker() {
    this.take('indent');
    this.position++;
    this.column++;
    this.take('quoteMarker');
    this.skipSpace(1);
  }

  private addParagraphLine(indent: number) {
    this.take('indent');
    this.paragraph ??= this.open('paragraph');
    this.takeSegment(this.paragraph, this.lineTo);
    this.extend([this.paragraph, ...this.containers]);
    this.hasHeaderLine = indent < codeIndent && this.continued === this.containers.length;
  }

  /** Turns the last line of the open paragraph into a header row if this line is a delimiter row. */
  private startTable(): boolean {
    const { paragraph } = this;
    if (!paragraph || !this.hasHeaderLine || this.continued < this.containers.length) return false;
    const align = readAlignments(this.source.slice(this.position, this.lineTo));
    const header = paragraph.segments[paragraph.segments.length - 1];
    const row = align && readRow(this.source, header.from, header.to, align, true);
    if (!row || row.cellCount !== align.length) return false;

    const lineEnding = this.leaves.findLastIndex(({ from }) => from === header.to);
    for (const leaf of [...row.leaves, ...this.leaves.splice(lineEnding)]) this.leaves.push(leaf);
    paragraph.segments.pop();
    if (paragraph.segments.length) {
      paragraph.to = paragraph.segments[paragraph.segments.length - 1].to;
    } else {
      this.siblings().pop();
      this.paragraph = null;
    }
    this.closeBlocks();
    const table = createBlock('table', header.from, { align });
    table.children.push(row.block);
    this.siblings().push(table);
    this.table = table;
    this.take('indent');
    this.take('marker', this.lineTo);
    this.extend([table, ...this.containers]);
    this.take('newline', this.lineEnd);
    return true;
  }

  private addRow(): boolean {
    const { table } = this;
    if (!table || this.continued < this.containers.length) return false;
    const align = table.attributes!.align as Align[];
    const { block, leaves } = readRow(this.source, this.position, this.lineTo, align, false);
    this.missingCells += align.length - block.children.length;
    if (this.missingCells > maximumMissingCells) return false;

    this.take('indent');
    table.children.push(block);
    for (const leaf of leaves) this.leaves.push(leaf);
    this.position = this.taken = this.lineTo;
    this.extend([table, ...this.containers]);
    return true;
  }

  private startHeading(): boolean {
    const marker = this.match(headingMarker);
    if (!marker) return false;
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
    this.extend([heading, ...this.containers]);
    return true;
  }

  private underlineHeading(): boolean {
    if (!this.paragraph || this.continued < this.containers.length) return false;
    if (!this.match(headingUnderline)) return false;
    this.takeDefinitions();
    const heading = this.paragraph;
    if (!heading) return false;
    heading.kind = 'heading';
    heading.attributes = { level: this.source[this.position] === '=' ? 1 : 2 };
    // Hiding the underline hides its whole line, so the line ending above it goes too.
    const textEnd = heading.segments[heading.segments.length - 1].to;
    this.leaves.findLast(({ from }) => from === textEnd)!.kind = 'marker';
    this.take('indent');
    this.take('marker', this.lineTo);
    this.extend([heading, ...this.containers]);
    this.closeBlocks();
    this.take('newline', this.lineEnd);
    return true;
  }

  private startRule(): boolean {
    if (!this.match(rule)) return false;
    const block = this.open('rule');
    this.take('marker', this.lineTo);
    this.extend([block, ...this.containers]);
    return true;
  }

  private startFence(indent: number): boolean {
    openingFence.lastIndex = this.position;
    const match = openingFence.exec(this.source);
    if (!match) return false;
    const markers = match[1] ?? match[3];
    const info = unescape(match[2] ?? match[4]).trim();
    const block = this.open('codeBlock', { fenced: true, info });
    const closing = new RegExp(`${markers[0]}{${markers.length},}[ \\t]*(?=[\\r\\n]|$)`, 'y');
    this.fence = { block, closing, indent };
    this.take('marker', this.lineEnd);
    this.extend([block, ...this.containers]);
    return true;
  }

  private continueFence({ block, closing, indent }: Fence) {
    const start = this.cursor();
    if (this.skipSpace() < codeIndent && this.match(closing)) {
      this.take('indent');
      this.take('marker', this.lineTo);
      this.extend([block, ...this.containers]);
      this.fence = null;
      this.take('newline', this.lineEnd);
      return;
    }
    this.restore(start);
    this.skipSpace(indent);
    this.takeCodeText();
    this.take('newline', this.lineEnd);
    this.extend([block, ...this.containers]);
  }

  private startIndentedCode() {
    this.skipSpace(codeIndent);
    const block = this.open('codeBlock', { fenced: false, info: '' });
    this.indentedCode = { block, blanks: [] };
    this.takeIndentedLine(block);
  }

  private continueIndentedCode({ block, blanks }: IndentedCode): boolean {
    const start = this.cursor();
    const indent = this.skipSpace();
    const isBlank = this.position === this.lineTo;
    this.restore(start);
    if (!isBlank && indent < codeIndent) return false;

    this.skipSpace(codeIndent);
    if (isBlank) {
      const leafIndex = this.leaves.length;
      const from = this.taken;
      this.takeCodeText();
      this.take('newline', this.lineEnd);
      const codeLeaves = this.leaves.splice(leafIndex);
      this.leaves.push({ kind: 'blank', from, to: this.lineEnd });
      blanks.push({ leafIndex, codeLeaves });
      this.endBlankLine();
      return true;
    }
    for (const { leafIndex, codeLeaves } of blanks.splice(0).reverse()) {
      this.leaves.splice(leafIndex, 1, ...codeLeaves);
    }
    this.takeIndentedLine(block);
    return true;
  }

  private takeIndentedLine(block: Block) {
    this.takeCodeText();
    this.extend([block, ...this.containers]);
    this.takeLineEnd();
  }

  private takeCodeText() {
    this.take('indent');
    if (this.tabRest) {
      this.take('text', this.position + 1);
      this.leaves[this.leaves.length - 1].value = ' '.repeat(this.tabRest);
    }
    this.take('text', this.lineTo);
  }

  private open(kind: Block['kind'], attributes?: Block['attributes']): Block {
    this.closeBlocks();
    this.take('indent');
    const block = createBlock(kind, this.position, attributes);
    this.parentOf(kind).children.push(block);
    this.blankAbove = Infinity;
    return block;
  }

  private parentOf(kind: Block['kind']): Block {
    if (kind !== 'listItem' && this.containers[this.continued - 1].kind === 'list') {
      this.containers.length = --this.continued;
    }
    const index = this.continued - 1;
    const parent = this.containers[index];
    if (this.blankAbove <= index && parent.children.length) {
      const list = parent.kind === 'listItem' ? this.containers[index - 1] : parent;
      if (list.kind === 'list') list.attributes!.tight = false;
    }
    return parent;
  }

  /** Moves the end of `blocks` to the last character taken. */
  private extend(blocks: Block[]) {
    for (const block of blocks) block.to = Math.max(block.to, this.taken);
  }

  private cursor(): Cursor {
    return { position: this.position, column: this.column, tabRest: this.tabRest };
  }

  private restore(cursor: Cursor) {
    Object.assign(this, cursor);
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
    this.position = this.taken = to;
  }
}
