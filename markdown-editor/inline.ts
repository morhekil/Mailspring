import type { LeafKind, MarkdownElement } from './parser.ts';

type InlineKind =
  | Extract<
      MarkdownElement['kind'],
      'strong' | 'emphasis' | 'strikethrough' | 'code' | 'link' | 'escape' | 'hardBreak'
    >
  | LeafKind;

/** A node whose offsets refer to the text of one block, without the line prefixes around it. */
export interface InlineNode {
  kind: InlineKind;
  from: number;
  to: number;
  children?: InlineNode[];
}

const plainText = /[^\n]+/y;
const trailingSpace = /[ \t]+$/;

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let position = 0;

  const push = (kind: InlineKind, to: number) => {
    if (to > position) nodes.push({ kind, from: position, to });
    position = to;
  };

  const contentEnd = text.length - (trailingSpace.exec(text)?.[0].length ?? 0);
  while (position < contentEnd) {
    if (text[position] === '\n') {
      push('softBreak', position + 1);
      continue;
    }
    plainText.lastIndex = position;
    plainText.exec(text);
    push('text', Math.min(plainText.lastIndex, contentEnd));
  }
  push('space', text.length);
  return nodes;
}
