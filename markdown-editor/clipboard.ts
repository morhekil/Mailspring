import type { MarkdownDocument, MarkdownNode } from './parser.ts';
import type { Range } from './reveal.ts';

/**
 * The source that copying, cutting or dragging a selection puts on the clipboard. Readers cannot
 * select syntax that is hidden, so a selection that covers all the text of an
 * inline element brings the syntax along. Any other selection is exact.
 */
export function copiedRange(document: MarkdownDocument, selected: Range): Range {
  if (selected.from === selected.to) return selected;
  return withInlineSyntax(document, selected);
}

const inlineKinds = new Set(['strong', 'emphasis', 'strikethrough', 'code', 'link', 'escape']);

/** Visits inner elements first, so that `**[label](url)**` grows by the link and then the bold. */
function withInlineSyntax(node: MarkdownDocument | MarkdownNode, range: Range): Range {
  if (!('children' in node) || node.to <= range.from || node.from >= range.to) return range;
  for (const child of node.children) range = withInlineSyntax(child, range);
  if (!inlineKinds.has(node.kind)) return range;
  const content = node.children.filter(({ kind }) => kind !== 'marker');
  if (!content.length || range.from > content[0].from || range.to < content.at(-1)!.to)
    return range;
  return {
    from: Math.min(range.from, node.from),
    to: Math.max(range.to, node.to),
  };
}

/** The text that a paste or drop inserts. */
export function pastedText(data: DataTransfer): string {
  return data.getData('text/plain').replace(/\r\n?/g, '\n');
}

/** The files that a paste or drop hands to the host. If there are any, nothing is inserted. */
export function pastedFiles(data: DataTransfer): File[] {
  return [...data.files];
}
