import { BlockParser } from './block-parser.ts';
import { TreeBuilder } from './tree-builder.ts';
import type { InlineParseCache } from './inline.ts';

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

/** Parses any input. Unfinished or unsupported syntax becomes text. */
export function parse(source: string, inlineCache?: InlineParseCache): MarkdownDocument {
  const blocks = new BlockParser(source);
  blocks.parse();
  inlineCache?.begin();
  const children = new TreeBuilder(source, blocks, inlineCache).build();
  return { kind: 'document', source, from: 0, to: source.length, children };
}
