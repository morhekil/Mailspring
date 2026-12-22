import type { MarkdownDocument, MarkdownLeaf, MarkdownNode } from './parser.ts';
import type { Range } from './reveal.ts';

/**
 * The source that copying, cutting or dragging a selection puts on the clipboard. Readers cannot
 * select syntax that is hidden or drawn as a bullet, so a selection that covers all the text of an
 * inline element, a heading or a list item's line brings the syntax along. Any other selection is
 * exact.
 */
export function copiedRange(document: MarkdownDocument, selected: Range): Range {
  return withListMarker(document, withSyntax(document, selected));
}

/**
 * What a mouse selection highlights, so that it shows what a copy takes along. If it stays inside an
 * element, only the text is highlighted, and typing over the text keeps the syntax.
 */
export function highlightedRange(document: MarkdownDocument, selected: Range): Range {
  const goesPast = ({ from, to }: Range) => selected.from < from || selected.to > to;
  return withSyntax(document, selected, goesPast);
}

const wrappingKinds = new Set([
  'strong',
  'emphasis',
  'strikethrough',
  'code',
  'link',
  'escape',
  'heading',
]);

/**
 * Adds the syntax of each inline element and heading whose text the range covers. Inner elements
 * come first, so that `**[label](url)**` grows by the link and then the bold.
 */
function withSyntax(
  node: MarkdownDocument | MarkdownNode,
  range: Range,
  includes: (element: Range) => boolean = () => true
): Range {
  if (!('children' in node) || node.to <= range.from || node.from >= range.to) return range;
  for (const child of node.children) range = withSyntax(child, range, includes);
  if (!wrappingKinds.has(node.kind) || !includes(node)) return range;
  const content = node.children.filter(({ kind }) => kind !== 'marker');
  if (!content.length || range.from > content[0].from || range.to < content.at(-1)!.to)
    return range;
  return { from: Math.min(range.from, node.from), to: Math.max(range.to, node.to) };
}

/** Grows to the whole line, so that a pasted item keeps its depth as well as its marker. */
function withListMarker(document: MarkdownDocument, range: Range): Range {
  const { source } = document;
  const from = source.lastIndexOf('\n', range.from - 1) + 1;
  const lineEnd = source.slice(range.from).search(/[\r\n]|$/) + range.from;
  const line = leavesIn(document, { from, to: lineEnd });
  const text = line.filter(({ kind }) => kind === 'text');
  const isCovered = text.length > 0 && text[0].from >= range.from && text.at(-1)!.to <= range.to;
  if (!isCovered || !line.some(({ kind }) => kind === 'listMarker')) return range;
  return { from, to: Math.max(range.to, lineEnd) };
}

function leavesIn(node: MarkdownDocument | MarkdownNode, range: Range): MarkdownLeaf[] {
  if (node.to <= range.from || node.from >= range.to) return [];
  return 'children' in node ? node.children.flatMap((child) => leavesIn(child, range)) : [node];
}

/** The text that a paste or drop inserts. */
export function pastedText(data: DataTransfer): string {
  return data.getData('text/plain').replace(/\r\n?/g, '\n');
}

/** The files that a paste or drop hands to the host. If there are any, nothing is inserted. */
export function pastedFiles(data: DataTransfer): File[] {
  const files = [...data.files];
  const isPicture = files.every(({ type }) => type.startsWith('image/'));
  return isPicture && pastedText(data) && hasRichText(data) ? [] : files;
}

/**
 * Spreadsheets put a picture of the copied cells next to their text, and the text is wanted. A
 * browser's "Copy image" adds HTML too, but only an `img`. `DOMParser` runs and loads nothing.
 */
function hasRichText(data: DataTransfer): boolean {
  const { body } = new DOMParser().parseFromString(data.getData('text/html'), 'text/html');
  body.querySelectorAll('style, script').forEach((element) => element.remove());
  return !!body.querySelector('table') || !!body.textContent!.trim();
}
