import type { MarkdownDocument } from './parser.ts';
import type { Range } from './reveal.ts';

/** The source that copying, cutting or dragging a selection puts on the clipboard. */
export function copiedRange(_document: MarkdownDocument, selected: Range): Range {
  return selected;
}

/** The text that a paste or drop inserts. */
export function pastedText(data: DataTransfer): string {
  return data.getData('text/plain').replace(/\r\n?/g, '\n');
}

/** The files that a paste or drop hands to the host. If there are any, nothing is inserted. */
export function pastedFiles(data: DataTransfer): File[] {
  return [...data.files];
}
