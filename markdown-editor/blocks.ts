import type { MarkdownElement } from './parser.ts';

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
  /** The bullet, or the character after the number, that every item of a list shares. */
  delimiter?: string;
  /** The columns a line needs to continue a list item. */
  contentIndent?: number;
}

export function createBlock(
  kind: Block['kind'],
  from: number,
  attributes?: Block['attributes']
): Block {
  return { kind, from, to: from, children: [], segments: [], attributes };
}

/** The text of a block without its line prefixes, one `\n` between lines. */
export function blockText(source: string, segments: Segment[]): string {
  let text = '';
  for (const segment of segments) {
    text += source.slice(segment.from, segment.to);
    if (hasLineEnding(segment) && segment !== segments[segments.length - 1]) text += '\n';
  }
  return text;
}

/** The parts of a table cell around an escaped pipe share a line. */
export function hasLineEnding({ to, end }: Segment): boolean {
  return end > to;
}
