import type { Command, Edit, Selection } from './edits.ts';
import {
  parse,
  type MarkdownDocument,
  type MarkdownElement,
  type MarkdownLeaf,
  type MarkdownNode,
} from './parser.ts';

type ListItem = MarkdownElement & { kind: 'listItem' };

/**
 * Starts a new line at the same quote level, or the next list item. On an empty item it ends the
 * list instead, and on a blank quoted line it leaves one quote.
 */
export const enter: Command = (document, selection) => {
  const { source } = document;
  const { from, to } = ordered(selection);
  const line = quoteLine(document, from);
  if (line?.isBlank && from === to) return asLineBreak(leaveBlankLine(document, line));
  if (line && !line.isInList) return asLineBreakOrNull(continueLine(document, selection, line));
  const path = pathTo(document, from);
  const items = path.filter((node) => node.kind === 'listItem');
  const item = items.at(-1);
  if (!item || from < item.children[0].to) return null;

  if (!source.slice(item.children[0].to, contentEnd(source, item)).trim()) {
    const parent = items.at(-2);
    const start = lineStart(source, item.from);
    const line = parent
      ? nextItem(source, parent)
      : afterBlankLine(source, start, prefix(source, item));
    return insert(start, contentEnd(source, item), line);
  }
  if (path.some(({ kind }) => kind === 'codeBlock')) return lineBreak(document, selection);
  return insert(from, to, `\n${nextItem(source, item)}`);
};

/** Starts a new line inside a quote or list item. */
export const lineBreak: Command = (document, selection) => {
  const { from, to } = ordered(selection);
  const quoted = quotedLine(document, from);
  if (quoted) return asLineBreak(continueQuote(document.source, selection, quoted));
  const item = pathTo(document, from).findLast((node) => node.kind === 'listItem');
  if (!item || from < item.children[0].to) return null;
  const { source } = document;
  const indent = ' '.repeat(contentStart(item) - item.from);
  return insert(from, to, `\n${prefix(source, item)}${indent}`);
};

/**
 * Deletes backwards from the start of a line's text, where the browser would stop at the hidden
 * syntax in front. Takes the line out of its innermost quote, or removes the marker if it starts a
 * list item or indented code. Otherwise joins it to the line above, or removes a blank line above.
 *
 * On a blank quoted line it removes the line. A blank line that alone keeps text out of the quote
 * above stays until the text is joined to that quote.
 */
export const backspace: Command = (document, { head }) => {
  const { source } = document;
  const start = lineStart(source, head);
  const end = lineEnd(source, head);
  const leaves = linePrefix(document, start);
  const textStart = leaves.at(-1)?.to ?? start;
  const blank = quotedLine(document, end);
  if (blank?.isEmpty && blank.quote.from >= start) return leaveQuote(source, blank, end);
  if ((blank?.isEmpty || head === start) && isSeparator(document, start))
    return insert(endAbove(source, start), endAbove(source, start), '');
  if (blank?.isEmpty) return insert(endAbove(source, start), end, '');
  if (head !== textStart) return null;

  const path = pathTo(document, head);
  if (path.some((node) => node.kind === 'codeBlock' && !node.fenced && node.from === head))
    return insert(Math.max(leaves.at(-1)!.from, head - codeIndent), head, '');
  const quoted = quotedLine(document, head);
  if (quoted && !quoted.isInCode) return leaveQuote(source, quoted, head);
  const marker = leaves.findLast(({ kind }) => kind !== 'indent');
  if (marker?.kind === 'listMarker') {
    const before = source.slice(start, marker.from);
    return continuesQuote(document, start, before + source.slice(head, end))
      ? insert(start, head, afterBlankLine(source, start, before))
      : insert(marker.from, head, '');
  }

  const above = lineAbove(source, start);
  if (isSeparator(document, above)) return insert(endAbove(source, above), head, '');
  const isAboveQuoted = linePrefix(document, above).some(({ kind }) => kind === 'quoteMarker');
  if (!leaves.length && !(isAboveQuoted && isBelowBlank(document, start))) return null;
  if (!isBelowBlank(document, start)) return insert(endAbove(source, start), head, '');
  const cursor = head - start + above;
  return { from: above, to: start, text: '', selection: { anchor: cursor, head: cursor } };
};

/** Deletes a line ending together with the hidden syntax in front of the next line's text. */
export const deleteForward: Command = (document, { head }) => {
  const ending = lineEnding(document.source, head);
  const next = ending ? linePrefix(document, head + ending.length) : [];
  return next.length ? insert(head, next.at(-1)!.to, '') : null;
};

/** Keys that work with Cmd on a Mac and Ctrl elsewhere. */
export const keyCommands: Record<string, Command> = {
  b: (document, selection) => toggle(document, selection, 'strong', '**'),
  i: (document, selection) => toggle(document, selection, 'emphasis', '*'),
  k: link,
  ']': (document, selection) => moveItems(document, selection, nestUnderPrevious),
  '[': (document, selection) => moveItems(document, selection, liftOutOfParent),
};

/** Removes the formatting if the selection is exactly formatted text, and otherwise adds it. */
function toggle(
  document: MarkdownDocument,
  selection: Selection,
  kind: 'strong' | 'emphasis',
  marker: string
): Edit | null {
  const { source } = document;
  const { from, to } = ordered(selection);
  if (from === to) return togglePair(document, from, marker);

  const spans = selectedText(document, from, to);
  const formatted = spans.map((span) => formattedAs(kind, span));
  const removeMarkers = ({ children }: MarkdownElement): Change[] =>
    [children[0], children.at(-1)!].map((leaf) => ({ from: leaf.from, to: leaf.to, text: '' }));
  if (formatted.every((element) => element))
    return combine(
      source,
      formatted.flatMap((element) => removeMarkers(element!)),
      (moved) => directed(selection, moved(spans[0].from), moved(spans.at(-1)!.to))
    );

  const wrapped = spans.map((span) => widen(span, kind));
  const inside = wrapped.map(({ block, ...span }) =>
    inlineElements(block).filter((element) => element.kind === kind && overlaps(element, span))
  );
  const changes = wrapped.flatMap(({ from, to }, i) => [
    { from, to: from, text: marker },
    ...inside[i].flatMap(removeMarkers).sort((a, b) => a.from - b.from),
    { from: to, to, text: marker },
  ]);

  // Markdown reads some markers as text, such as those around a full stop after a word.
  const total = (tree: MarkdownDocument) =>
    inlineElements(tree).filter((element) => element.kind === kind).length;
  const expected = total(document) - inside.flat().length + wrapped.length;
  if (total(parse(applyChanges(source, changes))) !== expected) return null;
  return combine(source, changes, (moved) =>
    directed(selection, moved(wrapped[0].from), moved(wrapped.at(-1)!.to) - marker.length)
  );
}

/** Adds an empty pair of markers around the cursor, or takes one back. */
function togglePair(document: MarkdownDocument, cursor: number, marker: string): Edit | null {
  if (inCode(document, cursor)) return null;
  const { source } = document;
  const before = source.slice(0, cursor).match(/\**$/)![0];
  const after = source.slice(cursor).match(/^\**/)![0];
  if (before === marker && after === marker)
    return insert(cursor - marker.length, cursor + marker.length, '');
  const head = cursor + marker.length;
  return { from: cursor, to: cursor, text: marker + marker, selection: { anchor: head, head } };
}

/** Makes a link of the selection and puts the cursor where its address goes. */
function link(document: MarkdownDocument, selection: Selection): Edit | null {
  const { source } = document;
  const { from, to } = ordered(selection);
  const spans = selectedText(document, from, to).map((span) => widen(span));
  if (from === to ? inCode(document, from) : spans.length !== 1) return null;
  const span = from === to ? { from, to } : spans[0];
  const links = pathTo(document, from).concat(spans.flatMap(({ block }) => inlineElements(block)));
  if (links.some((element) => element.kind === 'link' && overlaps(element, span))) return null;
  const text = `[${source.slice(span.from, span.to)}]()`;
  const head = span.from + text.length - 1;
  return { ...span, text, selection: { anchor: head, head } };
}

interface Range {
  from: number;
  to: number;
}

/** Selected text inside one paragraph, heading or table cell. */
interface Span extends Range {
  block: MarkdownElement;
}

/** The selected text of each block, without line markers and without spaces at its ends. */
function selectedText({ source, children }: MarkdownDocument, from: number, to: number): Span[] {
  const spans: Span[] = [];
  const visit = (node: MarkdownNode) => {
    if (!('children' in node) || node.from >= to || node.to <= from) return;
    if (!/^(paragraph|heading|tableCell)$/.test(node.kind)) return node.children.forEach(visit);
    const isContent = ({ kind }: MarkdownNode) =>
      !/^(marker|quoteMarker|indent|space|softBreak|newline)$/.test(kind);
    const lines = leavesOf(node).filter(({ kind }) =>
      /^(quoteMarker|indent|softBreak)$/.test(kind)
    );
    const isGap = (offset: number) =>
      /\s/.test(source[offset]) || lines.some((leaf) => leaf.from <= offset && offset < leaf.to);
    const span = {
      block: node,
      from: Math.max(from, node.children.find(isContent)?.from ?? node.to),
      to: Math.min(to, node.children.findLast(isContent)?.to ?? node.from),
    };
    while (span.from < span.to && isGap(span.from)) span.from++;
    while (span.from < span.to && isGap(span.to - 1)) span.to--;
    if (span.from < span.to) spans.push(span);
  };
  children.forEach(visit);
  return spans;
}

/** The element of a kind whose visible text is the span, whether or not its markers are in it. */
function formattedAs(kind: MarkdownElement['kind'], span: Span): MarkdownElement | undefined {
  return inlineElements(span.block).find((element) => {
    if (element.kind !== kind) return false;
    const texts = leavesOf(element).filter((leaf) => leaf.kind === 'text');
    return (
      span.from >= element.from &&
      span.from <= texts[0].from &&
      span.to >= texts.at(-1)!.to &&
      span.to <= element.to
    );
  });
}

/** Extends a span over elements it would otherwise cut in two, and over touched ones of a kind. */
function widen(span: Span, kind?: MarkdownElement['kind']): Span {
  const isWhole = (element: MarkdownElement) =>
    /^(code|escape|hardBreak)$/.test(element.kind) ||
    element.kind === kind ||
    (element.kind === 'link' && element.form === 'autolink');
  const widened = { ...span };
  for (let changed = true; changed; ) {
    changed = false;
    for (const element of inlineElements(span.block)) {
      const isInside =
        widened.from >= element.children[0].to && widened.to <= element.children.at(-1)!.from;
      if (!overlaps(element, widened) || (isInside && !isWhole(element))) continue;
      changed ||= element.from < widened.from || element.to > widened.to;
      widened.from = Math.min(widened.from, element.from);
      widened.to = Math.max(widened.to, element.to);
    }
  }
  return widened;
}

const overlaps = (a: Range, b: Range) => a.from < b.to && b.from < a.to;

function inCode(document: MarkdownDocument, offset: number): boolean {
  return pathTo(document, offset).some(({ kind }) => kind === 'code' || kind === 'codeBlock');
}

function inlineElements(node: MarkdownElement | MarkdownDocument): MarkdownElement[] {
  return node.children.flatMap((child) =>
    'children' in child ? [child, ...inlineElements(child)] : []
  );
}

function leavesOf(node: MarkdownElement): MarkdownLeaf[] {
  return node.children.flatMap((child) => ('children' in child ? leavesOf(child) : [child]));
}

const directed = ({ anchor, head }: Selection, from: number, to: number): Selection =>
  anchor <= head ? { anchor: from, head: to } : { anchor: to, head: from };

/** An item with its neighbours. `parent` is the item whose nested list holds it. */
interface PlacedItem {
  item: ListItem;
  siblings: ListItem[];
  index: number;
  parent: ListItem | null;
  quotes: number;
}

/** Where a run of items goes: the first marker, and the column it starts in. */
interface Destination {
  marker: string;
  column: number;
}

type Move = (source: string, first: PlacedItem) => Destination | null;

const nestUnderPrevious: Move = (source, { item, siblings, index }) => {
  const previous = siblings[index - 1];
  if (!previous) return null;
  const nested = previous.children.findLast((node) => 'children' in node);
  if (nested?.kind === 'list') {
    const items = nested.children.filter((node) => node.kind === 'listItem');
    return { marker: nextMarker(source, items.at(-1)!), column: column(source, items[0].from) };
  }
  // A list after text has to start at 1, or its number counts as text.
  const marker = markerOf(source, item).replace(/\d+/, '1');
  const space = previous.children[1]?.kind === 'indent' ? 0 : 1;
  return { marker, column: column(source, contentStart(previous)) + space };
};

const liftOutOfParent: Move = (source, { parent }) =>
  parent && { marker: nextMarker(source, parent), column: column(source, parent.from) };

function moveItems(document: MarkdownDocument, selection: Selection, move: Move): Edit | null {
  const { source } = document;
  const changes: Change[] = [];
  const touched = touchedItems(document, selection);
  let marker = '';
  let target: Destination | null = null;
  touched.forEach((placed, i) => {
    const { siblings, index, parent } = placed;
    if (index === 0 || touched[i - 1]?.item !== siblings[index - 1]) {
      target = move(source, placed);
      marker = target?.marker ?? '';
    } else marker = increment(marker);
    if (!target) return;
    changes.push(...shiftItem(source, placed, marker, target.column));

    const next = siblings[index + 1];
    const leavesNextBehind = move === liftOutOfParent && next && touched[i + 1]?.item !== next;
    if (parent && leavesNextBehind)
      changes.push({
        from: next.children[0].from,
        to: next.children[0].to,
        text: markerOf(source, next).replace(/\d+/, '1'),
      });
  });
  return combine(source, changes, (moved) => ({
    anchor: moved(selection.anchor),
    head: moved(selection.head),
  }));
}

/** Moves an item and everything in it to a column. */
function shiftItem(
  source: string,
  { item, quotes }: PlacedItem,
  marker: string,
  target: number
): Change[] {
  const [oldMarker] = item.children;
  const distance = target - column(source, item.from);
  const growth = marker.length - (oldMarker.to - oldMarker.from);
  const outer = new RegExp(`^(?:[ \\t]*>){0,${quotes}}`);
  const changes: Change[] = [];
  const end = contentEnd(source, item);
  for (let start = lineStart(source, item.from); start < end; ) {
    const [line] = source.slice(start).match(/^.*(?:\r\n|\r|\n)?/)!;
    const from = start + line.match(outer)![0].length;
    const to = from + source.slice(from, start + line.length).match(/^[ \t]*/)![0].length;
    const isFirst = start <= item.from;
    if (isFirst && to !== item.from) return [];
    const width = column(source, to) - column(source, from) + distance + (isFirst ? 0 : growth);
    if (source.slice(to, start + line.length).trim())
      changes.push({ from, to, text: ' '.repeat(Math.max(width, 0)) });
    if (isFirst) changes.push({ from: oldMarker.from, to: oldMarker.to, text: marker });
    start += line.length;
  }
  return changes;
}

/** A line that has quote markers. Its level is the number of them. */
interface QuoteLine {
  start: number;
  end: number;
  markers: MarkdownLeaf[];
  /** Where its text starts. The cursor counts as being there if it is among the hidden markers. */
  textStart: number;
  /** Whether it has only markers. An empty line of code is part of the code instead. */
  isBlank: boolean;
  isInCode: boolean;
  /** Whether the offset is in a list item inside the innermost quote. */
  isInList: boolean;
}

function quoteLine(document: MarkdownDocument, offset: number): QuoteLine | null {
  const { source } = document;
  const start = lineStart(source, offset);
  const markers = quoteMarkers(document, start);
  if (!markers.length) return null;
  const { to } = markers.at(-1)!;
  const end = lineEnd(source, offset);
  const textStart = /[ \t]/.test(source[to] ?? '') ? to + 1 : to;
  const path = elementsAt(document, Math.max(to, offset) - 1);
  const isInCode = path.some(({ kind }) => kind === 'codeBlock');
  const container = path.findLast(({ kind }) => /^(blockquote|listItem)$/.test(kind));
  return {
    start,
    end,
    markers,
    textStart,
    isBlank: !isInCode && !source.slice(to, end).trim(),
    isInCode,
    isInList: container?.kind === 'listItem',
  };
}

const quoteMarkers = (document: MarkdownDocument, start: number) =>
  linePrefix(document, start).filter(({ kind }) => kind === 'quoteMarker');

/** Starts a line with the same markers. An edit that would cut into the markers is ordinary. */
function continueLine(
  { source }: MarkdownDocument,
  selection: Selection,
  { markers, textStart }: QuoteLine
): Edit | null {
  const { from, to } = ordered(selection);
  if (from < textStart && from !== to) return null;
  const at = Math.max(from, textStart);
  return insert(at, Math.max(to, at), `\n${markersBefore(source, markers.at(-1)!.to)} `);
}

/**
 * Removes the innermost marker of a blank line. A line that leaves its last quote also gets an empty
 * line above, because other Markdown programs would read its text as part of the quote.
 */
function leaveBlankLine(document: MarkdownDocument, { start, end, markers }: QuoteLine): Edit {
  const { source } = document;
  const before = withSpace(source.slice(start, markers.at(-1)!.from));
  const isBelowQuote = start > 0 && quoteMarkers(document, lineAbove(source, start)).length > 0;
  return insert(start, end, markers.length === 1 && isBelowQuote ? `\n${before}` : before);
}

/** Puts a space behind a quote marker that has none. */
const withSpace = (before: string) => before.replace(/>$/, '> ');

/** A line whose innermost container is a quote. */
interface QuotedLine {
  start: number;
  quote: MarkdownElement;
  /** What makes a new line continue the quote. */
  prefix: string;
  /** A paragraph can go on without some of its quote markers. */
  lacksMarkers: boolean;
  isInCode: boolean;
  /** Whether the offset is behind all of its markers and in front of its text. */
  isAtStart: boolean;
  /** Whether it has only markers. An empty line of code is part of the code instead. */
  isEmpty: boolean;
}

/** The line around an offset, if a new line at the offset belongs in a quote. */
function quotedLine(document: MarkdownDocument, offset: number): QuotedLine | null {
  const { source } = document;
  const start = lineStart(source, offset);
  const markers = linePrefix(document, start).filter(({ kind }) => kind === 'quoteMarker');
  const passed = markers.filter(({ to }) => to <= offset);
  const path = elementsAt(document, Math.max(start, offset - 1));
  const containers = path.filter(({ kind }) => /^(blockquote|listItem)$/.test(kind));
  const quotes = containers.filter(({ kind }) => kind === 'blockquote');
  // The quotes whose markers follow the offset move down with the text.
  const quote = passed.length < markers.length ? quotes[passed.length - 1] : quotes.at(-1);
  const inner = containers[containers.indexOf(quote!) + 1];
  if (!quote || inner?.kind === 'listItem') return null;
  const lastMarker = markers.at(-1);
  const isInCode = path.some(({ kind }) => kind === 'codeBlock');
  const isAtStart =
    !!lastMarker &&
    lastMarker === passed.at(-1) &&
    !isInCode &&
    !source.slice(lastMarker.to, offset).trim();
  return {
    start,
    quote,
    prefix: `${markersBefore(source, quote.children[0].to)} `,
    lacksMarkers: passed.length <= quotes.indexOf(quote),
    isInCode,
    isAtStart,
    isEmpty: isAtStart && !source.slice(offset, lineEnd(source, offset)).trim(),
  };
}

/** Whether a line has nothing except quote markers and spaces. */
function isBlank(document: MarkdownDocument, start: number): boolean {
  const { source } = document;
  const leaves = linePrefix(document, start);
  const textStart = leaves.at(-1)?.to ?? start;
  const isInList = leaves.some(({ kind }) => kind === 'listMarker');
  return !isInList && !source.slice(textStart, lineEnd(source, textStart)).trim();
}

const isBelowBlank = (document: MarkdownDocument, start: number) =>
  start > 0 && isBlank(document, lineAbove(document.source, start));

/** Whether a blank line is all that keeps the line below it out of a quote above. */
function isSeparator(document: MarkdownDocument, start: number): boolean {
  const { source } = document;
  const end = lineEnd(source, start);
  const below = end + lineEnding(source, end).length;
  return (
    isBlank(document, start) &&
    continuesQuote(document, start, source.slice(below, lineEnd(source, below)))
  );
}

/**
 * Whether a line would belong to a deeper quote if it stood at `start`. Markdown continues a quoted
 * paragraph with a line that lacks its markers, unless the line starts another block.
 */
function continuesQuote(document: MarkdownDocument, start: number, line: string): boolean {
  if (start === 0 || !line.trim() || isBelowBlank(document, start)) return false;
  const above = elementsAt(document, endAbove(document.source, start) - 1);
  if (!above.some(({ kind }) => kind === 'paragraph')) return false;
  // Only the depth of the paragraph matters, so there is no need to parse the draft again.
  const paragraph = `${'> '.repeat(quotesIn(above))}text\n`;
  const depthBelow = (before: string) =>
    quotesIn(elementsAt(parse(before + line), before.length + line.length - 1));
  return depthBelow(paragraph) > depthBelow('');
}

const quotesIn = (path: MarkdownElement[]) =>
  path.filter(({ kind }) => kind === 'blockquote').length;

/** Moves the line's text, which starts at `textStart`, out of its innermost quote. */
function leaveQuote(source: string, { start, quote }: QuotedLine, textStart: number): Edit {
  if (quote.from >= start) return insert(quote.from, textStart, '');
  return insert(start, textStart, afterBlankLine(source, start, markersBefore(source, quote.from)));
}

function continueQuote(
  source: string,
  selection: Selection,
  { start, prefix, lacksMarkers }: QuotedLine
): Edit {
  const { from, to } = ordered(selection);
  const hasText = /[^\s>]/.test(source.slice(start, from));
  // Without its markers, an empty line would end the quote.
  if (lacksMarkers && !hasText) return insert(start, to, `${prefix.trimEnd()}\n${prefix}`);
  return insert(from, to, `\n${prefix}`);
}

const asLineBreak = (edit: Edit): Edit => ({ ...edit, isLineBreak: true });
const asLineBreakOrNull = (edit: Edit | null) => edit && asLineBreak(edit);

/** The items whose own lines the selection reaches, leaving out items inside another of them. */
function touchedItems(document: MarkdownDocument, selection: Selection): PlacedItem[] {
  const { source } = document;
  const { from, to } = ordered(selection);
  const touched: PlacedItem[] = [];
  const visit = (nodes: MarkdownNode[], parent: ListItem | null, quotes: number) => {
    for (const node of nodes) {
      if (!('children' in node) || node.from > to || node.to < from) continue;
      if (node.kind === 'blockquote') visit(node.children, null, quotes + 1);
      if (node.kind !== 'list') continue;
      const siblings = node.children.filter((child) => child.kind === 'listItem');
      for (const [index, item] of siblings.entries()) {
        const nested = item.children.find(({ kind }) => kind === 'list' || kind === 'blockquote');
        const start = lineStart(source, item.from);
        const end = nested ? lineAbove(source, nested.from) : contentEnd(source, item);
        const reaches = from === to ? from >= start : to > start;
        if (reaches && from <= Math.max(end, contentStart(item)))
          touched.push({ item, siblings, index, parent, quotes });
        else visit(item.children, item, quotes);
      }
    }
  };
  visit(document.children, null, 0);
  return touched;
}

/** Counts columns with a tab stop every four, as Markdown indentation does. */
function column(source: string, offset: number): number {
  let count = 0;
  for (const character of source.slice(lineStart(source, offset), offset))
    count += character === '\t' ? 4 - (count % 4) : 1;
  return count;
}

interface Change {
  from: number;
  to: number;
  text: string;
}

function applyChanges(source: string, changes: Change[]): string {
  let result = '';
  let position = 0;
  for (const { from, to, text } of changes) {
    result += source.slice(position, from) + text;
    position = to;
  }
  return result + source.slice(position);
}

/** Joins changes, given in source order, into one edit. `moved` follows an offset through them. */
function combine(
  source: string,
  changes: Change[],
  select: (moved: (offset: number) => number) => Selection
): Edit | null {
  const real = changes.filter(({ from, to, text }) => source.slice(from, to) !== text);
  if (!real.length) return null;
  const { from } = real[0];
  const { to } = real.at(-1)!;
  const result = applyChanges(source, real);
  const text = result.slice(from, result.length - (source.length - to));
  const moved = (offset: number) =>
    real.reduce((result, change) => {
      if (change.to <= offset) return result + change.text.length - (change.to - change.from);
      return change.from < offset
        ? result - (offset - change.from) + Math.min(offset - change.from, change.text.length)
        : result;
    }, offset);
  return text === source.slice(from, to) ? null : { from, to, text, selection: select(moved) };
}

const codeIndent = 4;

/** The line ending that covers an offset. */
function lineEnding(source: string, offset: number): string {
  if (source.startsWith('\r\n', offset)) return '\r\n';
  if (source[offset] === '\n' && source[offset - 1] === '\r') return '\r\n';
  return /[\r\n]/.test(source[offset] ?? '') ? source[offset] : '';
}

/** The leaves in front of a line's text: quote and list markers, and indentation. */
export function linePrefix({ children }: MarkdownDocument, start: number): MarkdownLeaf[] {
  const leaves: MarkdownLeaf[] = [];
  const collect = (node: MarkdownNode): boolean => {
    if (node.to <= start) return true;
    if ('children' in node) return node.children.every(collect);
    const isPrefix = /^(quoteMarker|listMarker|indent)$/.test(node.kind);
    if (isPrefix) leaves.push(node);
    return isPrefix;
  };
  children.every(collect);
  return leaves;
}

/**
 * The start of a line that follows a list or quote. Without a blank line in between, Markdown would
 * read text typed there as part of the last paragraph above.
 */
function afterBlankLine(source: string, start: number, before: string): string {
  const previous = source.slice(lineAbove(source, start), start);
  return start === 0 || !/[^\s>]/.test(previous) ? before : `${before.trimEnd()}\n${before}`;
}

function nextItem(source: string, item: ListItem): string {
  const [marker] = item.children;
  const space = source.slice(marker.to, contentStart(item)) || ' ';
  return prefix(source, item) + nextMarker(source, item) + space;
}

function nextMarker(source: string, item: ListItem): string {
  return markerOf(source, item).replace(/\d+/, String(item.number + 1));
}

function markerOf(source: string, { children: [marker] }: ListItem): string {
  return source.slice(marker.from, marker.to);
}

const increment = (marker: string) => marker.replace(/\d+/, (number) => String(+number + 1));

/** What precedes an item's marker on its line, with the markers of outer items blanked out. */
const prefix = (source: string, item: ListItem) => markersBefore(source, item.from);

/** What precedes an offset on its line, with list markers blanked out. */
function markersBefore(source: string, offset: number): string {
  return source.slice(lineStart(source, offset), offset).replace(/[^>\s]/g, ' ');
}

function contentStart({ children: [marker, space] }: ListItem): number {
  return space?.kind === 'indent' ? space.to : marker.to;
}

/** The end of an element without the line endings that follow it. */
function contentEnd(source: string, { from, to }: MarkdownNode): number {
  return from + source.slice(from, to).replace(/[\r\n][\s>]*$/, '').length;
}

export function lineStart(source: string, offset: number): number {
  let start = Math.max(offset, 0);
  while (start > 0 && source[start - 1] !== '\n' && source[start - 1] !== '\r') start--;
  return start;
}

function lineEnd(source: string, offset: number): number {
  return offset + source.slice(offset).match(/^[^\r\n]*/)![0].length;
}

const lineAbove = (source: string, start: number) => lineStart(source, endAbove(source, start));

/** The end of the line above, in front of its line ending. */
const endAbove = (source: string, start: number) => start - lineEnding(source, start - 1).length;

/** The elements around an offset, from the outside in. */
function pathTo({ source, children }: MarkdownDocument, offset: number): MarkdownElement[] {
  const path: MarkdownElement[] = [];
  let nodes = children;
  for (;;) {
    const inside = nodes.findLast(
      (node): node is MarkdownElement =>
        'children' in node && node.from <= offset && offset <= contentEnd(source, node)
    );
    if (!inside) return path;
    path.push(inside);
    nodes = inside.children;
  }
}

/** The elements that hold the character at an offset, from the outside in. */
function elementsAt({ children }: MarkdownDocument, offset: number): MarkdownElement[] {
  const path: MarkdownElement[] = [];
  const holds = (node: MarkdownNode): node is MarkdownElement =>
    'children' in node && node.from <= offset && offset < node.to;
  for (let node = children.find(holds); node; node = node.children.find(holds)) path.push(node);
  return path;
}

function insert(from: number, to: number, text: string): Edit {
  const cursor = from + text.length;
  return { from, to, text, selection: { anchor: cursor, head: cursor } };
}

const ordered = ({ anchor, head }: Selection) => ({
  from: Math.min(anchor, head),
  to: Math.max(anchor, head),
});
