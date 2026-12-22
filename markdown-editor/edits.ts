import type { MarkdownDocument } from './parser.ts';
import type { Range } from './reveal.ts';

/** Offsets into the source. `head` is the end that moves when the selection is extended. */
export interface Selection {
  anchor: number;
  head: number;
}

/**
 * Replaces `[from, to)` with `text`. The selection is where the edit leaves it. Without a range and
 * text, the edit only moves the cursor.
 */
export interface Edit extends Range {
  text: string;
  selection: Selection;
  /** Backspace takes the edit back if it comes next. */
  isLineBreak?: true;
}

/** What a key does to a document. `null` means that it has no special meaning here. */
export type Command = (document: MarkdownDocument, selection: Selection) => Edit | null;

export const cursorAt = (offset: number): Selection => ({ anchor: offset, head: offset });

export const rangeOf = ({ anchor, head }: Selection): Range => ({
  from: Math.min(anchor, head),
  to: Math.max(anchor, head),
});

/** Puts text in place of a range and the cursor after it. */
export const replacement = ({ from, to }: Range, text: string): Edit => ({
  from,
  to,
  text,
  selection: cursorAt(from + text.length),
});
