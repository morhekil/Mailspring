import type { Command, Edit, Selection } from './edits.ts';
import type { MarkdownDocument, MarkdownElement, MarkdownLeaf, MarkdownNode } from './parser.ts';

type ListItem = MarkdownElement & { kind: 'listItem' };

/** Starts the next list item, or ends the list on an empty one. */
export const enter: Command = (document, selection) => {
  const { source } = document;
  const { from, to } = ordered(selection);
  const path = pathTo(document, from);
  const items = path.filter((node) => node.kind === 'listItem');
  const item = items.at(-1);
  if (!item || from < item.children[0].to) return null;

  if (!source.slice(item.children[0].to, contentEnd(source, item)).trim()) {
    const parent = items.at(-2);
    const start = lineStart(source, item.from);
    const line = parent ? nextItem(source, parent) : endOfList(source, start, item);
    return insert(start, contentEnd(source, item), line);
  }
  if (path.some(({ kind }) => kind === 'codeBlock')) return lineBreak(document, selection);
  return insert(from, to, `\n${nextItem(source, item)}`);
};

/** Starts a new line inside a list item. */
export const lineBreak: Command = (document, selection) => {
  const { from, to } = ordered(selection);
  const item = pathTo(document, from).findLast((node) => node.kind === 'listItem');
  if (!item || from < item.children[0].to) return null;
  const { source } = document;
  const indent = ' '.repeat(contentStart(item) - item.from);
  return insert(from, to, `\n${prefix(source, item)}${indent}`);
};

/**
 * Deletes backwards from the start of a line's text, where the browser would stop at the hidden
 * syntax in front. Removes the marker if the line starts a list item, quote or indented code, and
 * otherwise joins the line to the one above, or removes a blank line above.
 */
export const backspace: Command = (document, { head }) => {
  const { source } = document;
  const start = lineStart(source, head);
  const leaves = linePrefix(document, start);
  const marker = leaves.findLast(({ kind }) => kind !== 'indent');
  if (!leaves.length || leaves.at(-1)!.to !== head) return null;

  const path = pathTo(document, head);
  if (path.some((node) => node.kind === 'codeBlock' && !node.fenced && node.from === head))
    return insert(Math.max(leaves.at(-1)!.from, head - codeIndent), head, '');
  if (marker && (marker.kind === 'listMarker' || path.some(startsQuote(marker))))
    return insert(marker.from, head, '');

  const above = lineAbove(source, start);
  if (/[^\s>]/.test(source.slice(above, start)))
    return insert(start - lineEnding(source, start - 1).length, head, '');
  const cursor = head - start + above;
  return { from: above, to: start, text: '', selection: { anchor: cursor, head: cursor } };
};

/** Deletes a line ending together with the hidden syntax in front of the next line's text. */
export const deleteForward: Command = (document, { head }) => {
  const ending = lineEnding(document.source, head);
  const next = ending ? linePrefix(document, head + ending.length) : [];
  return next.length ? insert(head, next.at(-1)!.to, '') : null;
};

const codeIndent = 4;

const startsQuote = (marker: MarkdownLeaf) => (node: MarkdownElement) =>
  node.kind === 'blockquote' && node.from === marker.from;

/** The line ending that covers an offset. */
function lineEnding(source: string, offset: number): string {
  if (source.startsWith('\r\n', offset)) return '\r\n';
  if (source[offset] === '\n' && source[offset - 1] === '\r') return '\r\n';
  return /[\r\n]/.test(source[offset] ?? '') ? source[offset] : '';
}

/** The leaves in front of a line's text: quote and list markers, and indentation. */
function linePrefix({ children }: MarkdownDocument, start: number): MarkdownLeaf[] {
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

/** A blank line has to follow the list, or text typed next would continue its last item. */
function endOfList(source: string, start: number, item: ListItem): string {
  const before = prefix(source, item);
  const previous = source.slice(lineAbove(source, start), start);
  return start === 0 || !/[^\s>]/.test(previous) ? before : `${before.trimEnd()}\n${before}`;
}

function nextItem(source: string, item: ListItem): string {
  const [marker] = item.children;
  const space = source.slice(marker.to, contentStart(item)) || ' ';
  return prefix(source, item) + nextMarker(source, item) + space;
}

function nextMarker(source: string, { children: [marker], number }: ListItem): string {
  return source.slice(marker.from, marker.to).replace(/\d+/, String(number + 1));
}

/** What precedes an item's marker on its line, with the markers of outer items blanked out. */
function prefix(source: string, item: ListItem): string {
  return source.slice(lineStart(source, item.from), item.children[0].from).replace(/[^>\s]/g, ' ');
}

function contentStart({ children: [marker, space] }: ListItem): number {
  return space?.kind === 'indent' ? space.to : marker.to;
}

/** The end of an element without the line endings that follow it. */
function contentEnd(source: string, { from, to }: MarkdownNode): number {
  return from + source.slice(from, to).replace(/[\r\n][\s>]*$/, '').length;
}

function lineStart(source: string, offset: number): number {
  const before = source.slice(0, Math.max(offset, 0));
  return Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1;
}

function lineAbove(source: string, start: number): number {
  return lineStart(source, start - lineEnding(source, start - 1).length);
}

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

function insert(from: number, to: number, text: string): Edit {
  const cursor = from + text.length;
  return { from, to, text, selection: { anchor: cursor, head: cursor } };
}

const ordered = ({ anchor, head }: Selection) => ({
  from: Math.min(anchor, head),
  to: Math.max(anchor, head),
});
