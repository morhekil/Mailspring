import type { MarkdownDocument, MarkdownElement, MarkdownLeaf, MarkdownNode } from './parser.ts';

/**
 * What the editor shows for a document. The texts of a layout, read in order, are the source:
 * hidden syntax is present and carries a class.
 */
export type LayoutNode = LayoutText | LayoutElement;

export interface LayoutText {
  text: string;
  from: number;
  dom?: Text;
}

export interface LayoutElement {
  tag: string;
  className: string;
  from: number;
  children: LayoutNode[];
  dom?: HTMLElement;
}

export const isText = (node: LayoutNode): node is LayoutText => 'text' in node;

const tags: Partial<Record<MarkdownNode['kind'], string>> = {
  strong: 'strong',
  emphasis: 'em',
};

export function layout(document: MarkdownDocument): LayoutElement[] {
  return new Builder(document.source).document(document);
}

class Builder {
  private source: string;

  constructor(source: string) {
    this.source = source;
  }

  document({ children, to }: MarkdownDocument): LayoutElement[] {
    const blocks: LayoutElement[] = [];
    for (const node of children) {
      if (node.kind === 'blank') blocks.push(this.line(node.from, [this.hidden(node)]));
      else if ('children' in node) blocks.push(this.element('p', '', node, this.inline(node)));
      else blocks[blocks.length - 1].children.push(this.hidden(node));
    }
    if (!this.source || /[\r\n]$/.test(this.source)) blocks.push(this.line(to, []));
    return blocks;
  }

  /** A line without text. The line break gives it height and a place for the cursor. */
  private line(from: number, children: LayoutNode[]): LayoutElement {
    const filler = { tag: 'br', className: '', from, children: [] };
    return { tag: 'div', className: 'md-blank', from, children: [filler, ...children] };
  }

  private inline(parent: MarkdownElement): LayoutNode[] {
    return parent.children.map((node) =>
      'children' in node
        ? this.element(tags[node.kind] ?? 'span', '', node, this.inline(node))
        : this.text(node)
    );
  }

  private element(
    tag: string,
    className: string,
    { from }: MarkdownNode,
    children: LayoutNode[]
  ): LayoutElement {
    return { tag, className, from, children };
  }

  private hidden(leaf: MarkdownLeaf): LayoutElement {
    return this.element('span', 'md-hidden', leaf, [this.text(leaf)]);
  }

  private text({ from, to }: MarkdownLeaf): LayoutText {
    return { text: this.source.slice(from, to), from };
  }
}
