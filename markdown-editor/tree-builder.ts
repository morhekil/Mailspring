import type { BlockParser } from './block-parser.ts';
import { blockText, hasLineEnding } from './blocks.ts';
import type { Block, Segment } from './blocks.ts';
import { parseInline } from './inline.ts';
import type { InlineNode, InlineParseCache } from './inline.ts';
import type { LeafKind, MarkdownElement, MarkdownLeaf, MarkdownNode } from './parser.ts';

/** Joins the blocks, their structural leaves and the inline nodes into one tree, in source order. */
export class TreeBuilder {
  private source: string;
  private blocks: BlockParser;
  private inlineCache?: InlineParseCache;
  private nextLeaf = 0;

  constructor(source: string, blocks: BlockParser, inlineCache?: InlineParseCache) {
    this.source = source;
    this.blocks = blocks;
    this.inlineCache = inlineCache;
  }

  build(): MarkdownNode[] {
    return this.children(this.blocks.root);
  }

  private children(block: Block): MarkdownNode[] {
    const nodes: MarkdownNode[] = [];
    if (block.segments.length) this.placeText(block, nodes);
    for (const child of block.children) {
      this.takeLeaves(child.from, nodes);
      const { kind, from, to, attributes } = child;
      const children = this.children(child);
      nodes.push(createElement({ kind, from, to, children }, attributes));
    }
    this.takeLeaves(block.to, nodes);
    return nodes;
  }

  private takeLeaves(to: number, nodes: MarkdownNode[]) {
    const { leaves } = this.blocks;
    while (this.nextLeaf < leaves.length && leaves[this.nextLeaf].from < to) {
      nodes.push(leaves[this.nextLeaf++]);
    }
  }

  private placeText({ kind, segments }: Block, nodes: MarkdownNode[]) {
    const text = blockText(this.source, segments);
    // A reference link can change even when the text of this block is identical.
    const cache = kind !== 'definition' && !text.includes('[') ? this.inlineCache : undefined;
    const inline: InlineNode[] =
      kind === 'definition'
        ? [{ kind: 'marker', from: 0, to: text.length }]
        : (cache?.read(text, this.blocks.references) ?? parseInline(text, this.blocks.references));
    if (segments.length === 1) {
      const { from } = segments[0];
      this.takeLeaves(from, nodes);
      for (const node of inline) nodes.push(cache ? copyNode(node, from) : moveNode(node, from));
      return;
    }
    const position: TextPosition = { segments, index: 0, start: 0 };
    for (const node of inline) this.placeNode(node, position, nodes);
  }

  private placeNode(node: InlineNode, position: TextPosition, nodes: MarkdownNode[]) {
    this.enterSegment(node.from, position, nodes);
    if (!node.children) return this.placeLeaf(node, position, nodes);
    const children: MarkdownNode[] = [];
    for (const child of node.children) this.placeNode(child, position, children);
    const { from } = children[0];
    const { to } = children[children.length - 1];
    nodes.push({ ...node, from, to, children } as MarkdownElement);
  }

  /** Splits a leaf wherever a line prefix or an escaped pipe interrupts it. */
  private placeLeaf(node: InlineNode, position: TextPosition, nodes: MarkdownNode[]) {
    const kind = node.kind as LeafKind;
    let offset = node.from;
    while (offset < node.to) {
      const segment = this.enterSegment(offset, position, nodes);
      const from = segment.from + offset - position.start;
      if (from === segment.to) {
        nodes.push({ kind: kind === 'text' ? 'newline' : kind, from, to: segment.end });
        // The block parser recorded the same line ending.
        this.nextLeaf++;
        offset++;
        continue;
      }
      const to = Math.min(segment.to, from + node.to - offset);
      const leaf: MarkdownLeaf = { kind, from, to };
      if (node.value !== undefined) leaf.value = node.value;
      nodes.push(leaf);
      offset += to - from;
    }
  }

  /** Moves to the segment holding `offset` and yields the leaves in front of it. */
  private enterSegment(offset: number, position: TextPosition, nodes: MarkdownNode[]): Segment {
    const segment = position.segments[position.index];
    const length = segment.to - segment.from + (hasLineEnding(segment) ? 1 : 0);
    if (offset === position.start + length && position.index < position.segments.length - 1) {
      position.start += length;
      position.index++;
    }
    const current = position.segments[position.index];
    this.takeLeaves(current.from, nodes);
    return current;
  }
}

/** Publishes a node of text that no line prefix interrupts. Copying it would only make garbage. */
function moveNode(node: InlineNode, by: number): MarkdownNode {
  node.from += by;
  node.to += by;
  if (node.children) for (const child of node.children) moveNode(child, by);
  return node as MarkdownNode;
}

function copyNode(node: InlineNode, by: number): MarkdownNode {
  const from = node.from + by;
  const to = node.to + by;
  if (node.children) {
    return {
      ...node,
      from,
      to,
      children: node.children.map((child) => copyNode(child, by)),
    } as MarkdownElement;
  }
  const leaf: MarkdownLeaf = { kind: node.kind as LeafKind, from, to };
  if (node.value !== undefined) leaf.value = node.value;
  return leaf;
}

/** Assigning only existing attributes is measurably faster than spreading them into every node. */
function createElement(
  element: { kind: string; from: number; to: number; children: MarkdownNode[] },
  attributes?: object
): MarkdownElement {
  return (attributes ? Object.assign(element, attributes) : element) as MarkdownElement;
}

/** The segment that the text offsets have reached. Its text starts at offset `start`. */
interface TextPosition {
  segments: Segment[];
  index: number;
  start: number;
}
