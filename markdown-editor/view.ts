import {
  isBlank,
  isText,
  layout,
  relayout,
  type LayoutElement,
  type LayoutNode,
  type LayoutText,
} from './layout.ts';
import type { MarkdownDocument } from './parser.ts';
import { isRevealed, type RevealState } from './reveal.ts';

type Position = [node: Node, offset: number];

/**
 * Neighbouring blocks in a positioned box of their own. After a change Chromium lays out the box
 * it is in, and not every block and blank line of the draft.
 */
interface Group {
  dom: HTMLElement;
  /** How many blocks it holds. */
  size: number;
}

const groupSize = 100;

/** Keeps an element's DOM equal to a layout and maps between source offsets and DOM positions. */
export class View {
  private root: HTMLElement;
  private blocks: LayoutElement[] = [];
  /** What `blocks` shows, unless the browser has changed the DOM. */
  private document: MarkdownDocument | null = null;
  private groups: Group[];
  private revealable = new WeakMap<LayoutElement, LayoutElement[]>();
  private revealed = new Set<HTMLElement>();

  constructor(root: HTMLElement) {
    this.root = root;
    this.groups = [{ dom: createGroup(), size: 0 }];
    root.append(this.groups[0].dom);
  }

  render(document: MarkdownDocument) {
    const { blocks } = this;
    this.blocks = this.document
      ? relayout(document, { document: this.document, blocks })
      : layout(document);
    this.document = document;
    this.regroup(blocks, this.blocks);
  }

  /**
   * Updates the groups that hold a changed block. Only the first group may start with a blank line,
   * because the space above one depends on the block in front of it.
   */
  private regroup(before: LayoutElement[], after: LayoutElement[]) {
    const { groups } = this;
    const { start, end } = commonEnds(before, after);
    const changedTo = before.length - end;
    let first = 0;
    let from = 0;
    while (first < groups.length - 1 && from + groups[first].size <= start)
      from += groups[first++].size;
    if (first && from === start && isBlank(after[start])) from -= groups[--first].size;
    let last = first;
    let to = from + groups[first].size;
    while (to < changedTo) to += groups[++last].size;

    // The blocks after the change stay in the last group, and all others go to the first one.
    let staying = last > first ? to - changedTo : 0;
    const newTo = after.length - (before.length - to);
    while (staying && isBlank(after[newTo - staying])) staying--;
    for (const { dom } of before.slice(from + groups[first].size, to - staying)) dom!.remove();
    const blocks = after.slice(from, newTo - staying);
    patch(groups[first].dom, before.slice(from, from + groups[first].size), blocks);

    const parts = split(blocks);
    const updated = parts.map((part, i) => {
      const group = { dom: i ? createGroup() : groups[first].dom, size: part.length };
      if (i) group.dom.append(...part.map(({ dom }) => dom!));
      return group;
    });
    groups[first].dom.after(...updated.slice(1).map(({ dom }) => dom));
    if (last > first) updated.push({ dom: groups[last].dom, size: staying });
    const kept = updated.filter(({ size }) => size);
    for (const { dom } of groups.splice(first, last - first + 1, ...kept))
      if (!kept.some((group) => group.dom === dom)) dom.remove();
  }

  /** Makes the next render rebuild the block at an offset, because the browser changed its DOM. */
  forget(offset: number) {
    const block = this.blockAt(offset);
    if (block) block.tag = '';
    this.document = null;
  }

  /**
   * Shows and hides syntax, and returns whether anything changed. Only classes change, so the
   * browser keeps its selection and its column for up and down.
   */
  reveal(state: RevealState): boolean {
    const revealed = new Set<HTMLElement>();
    this.blocks.forEach((block, i) => {
      const by = block.moved ?? 0;
      // A blank line also shows while the cursor is in another one of its run.
      const run = isBlank(block) ? block.reveal : undefined;
      const from = run ? run.from + by : block.from;
      const to = run ? run.to + by : (this.blocks[i + 1]?.from ?? Infinity);
      if (!state.ranges.some((range) => range.from <= to && range.to >= from)) return;
      const ranges = state.ranges.map(({ from, to }) => ({ from: from - by, to: to - by }));
      for (const { dom, reveal } of this.revealableIn(block))
        if (isRevealed(reveal!, { ...state, ranges })) revealed.add(dom!);
    });
    const hidden = this.revealed.difference(revealed);
    const shown = revealed.difference(this.revealed);
    for (const dom of hidden) dom.classList.remove('md-on');
    for (const dom of shown) dom.classList.add('md-on');
    this.revealed = revealed;
    return hidden.size + shown.size > 0;
  }

  private revealableIn(block: LayoutElement): LayoutElement[] {
    let found = this.revealable.get(block);
    if (!found) {
      found = [];
      collectRevealable(block, found);
      this.revealable.set(block, found);
    }
    return found;
  }

  /** Counts the source characters in front of a DOM position. */
  offsetAt(node: Node, offset: number): number {
    const block = this.blockOf(node);
    const range = document.createRange();
    range.setStart(block?.dom ?? this.root, 0);
    range.setEnd(node, offset);
    return (block?.from ?? 0) + range.toString().length;
  }

  /**
   * The visible DOM position for a source offset. Between two texts it prefers content over
   * syntax, and the end of a text over the start of the next one, so that an input method
   * composes inside the element that the cursor is in. An offset in hidden text gets the nearest
   * position on its line.
   */
  positionAt(offset: number): Position {
    const block = this.blockAt(offset);
    offset -= block?.moved ?? 0;
    let best: Position | null = null;
    let bestRank = 0;
    let before: Position | null = null;
    let after: Position | null = null;
    let isPastLine = false;
    const visit = (node: LayoutNode, isShown: boolean, isSyntax: boolean) => {
      if (isPastLine) return;
      if (!isText(node)) {
        isShown &&= this.isShown(node);
        isSyntax ||= node.className.startsWith('md-mark');
        for (const child of node.children) visit(child, isShown, isSyntax);
        if (node.tag !== 'br') return;
      }
      const text = isText(node) ? node.text : '';
      const at = offset - node.from;
      const endsLine = text.endsWith('\n') || text.endsWith('\r');
      if (endsLine && at >= text.length) {
        best = before = null;
        bestRank = 0;
        return;
      }
      isPastLine = endsLine;
      if (!isShown) return;
      const position: Position = isText(node)
        ? [node.dom!, Math.min(Math.max(at, 0), text.length)]
        : [node.dom!.parentNode!, childIndex(node.dom!)];
      const rank = isSyntax ? 1 : at ? 3 : 2;
      if (at < 0) after ??= position;
      else if (at > text.length) before = position;
      else if (rank > bestRank) [best, bestRank] = [position, rank];
    };
    if (block) visit(block, true, false);
    return best ?? after ?? before ?? [this.root, 0];
  }

  /** Whether no text between two offsets shows. */
  isHidden(from: number, to: number): boolean {
    return this.blocks.every((block, i) => {
      const next = this.blocks[i + 1]?.from ?? Infinity;
      if (block.from >= to || next <= from) return true;
      const by = block.moved ?? 0;
      const hides = (node: LayoutNode): boolean =>
        isText(node)
          ? node.from + by >= to || node.from + by + node.text.length <= from
          : !this.isShown(node) || node.children.every(hides);
      return hides(block);
    });
  }

  private blockOf(node: Node): LayoutElement | undefined {
    let from = 0;
    for (const { dom, size } of this.groups) {
      if (dom.contains(node))
        return this.blocks.slice(from, from + size).find((block) => block.dom!.contains(node));
      from += size;
    }
  }

  private blockAt = (offset: number) => this.blocks.findLast(({ from }) => from <= offset);

  private isShown({ className, dom }: LayoutElement): boolean {
    if (className.includes('md-hidden')) return false;
    return !className.includes('md-syntax') || this.revealed.has(dom!);
  }
}

function collectRevealable(node: LayoutNode, found: LayoutElement[]) {
  if (isText(node)) return;
  if (node.reveal) found.push(node);
  for (const child of node.children) collectRevealable(child, found);
}

function createGroup(): HTMLElement {
  const dom = document.createElement('div');
  dom.className = 'md-group';
  return dom;
}

/** Shares out blocks among groups, once there are far more than one should hold. */
function split(blocks: LayoutElement[]): LayoutElement[][] {
  const parts: LayoutElement[][] = [[]];
  for (const block of blocks) {
    const isFull = blocks.length > 2 * groupSize && parts[parts.length - 1].length >= groupSize;
    if (isFull && !isBlank(block)) parts.push([]);
    parts[parts.length - 1].push(block);
  }
  return parts;
}

const childIndex = (node: Node) => Array.prototype.indexOf.call(node.parentNode!.childNodes, node);

/**
 * Turns the children `before` into `after`, reusing DOM nodes. Unchanged nodes stay in place, which
 * keeps the browser's spelling marks and the selection inside them.
 */
function patch(parent: Node, before: LayoutNode[], after: LayoutNode[]) {
  const { start, end } = commonEnds(before, after);
  const removed = before.slice(start, before.length - end);
  const next = end ? before[before.length - end].dom! : null;
  for (const [i, node] of after.slice(start, after.length - end).entries()) {
    const old = removed[i];
    if (!old) parent.insertBefore(create(node), next);
    else if (!update(old, node)) parent.replaceChild(create(node), old.dom!);
  }
  for (const old of removed.slice(after.length - end - start)) old.dom!.remove();
}

/** Counts the identical nodes at both ends and takes over their DOM. */
function commonEnds(before: LayoutNode[], after: LayoutNode[]): { start: number; end: number } {
  const shared = Math.min(before.length, after.length);
  let start = 0;
  while (start < shared && adopt(before[start], after[start])) start++;
  let end = 0;
  while (
    end < shared - start &&
    adopt(before[before.length - 1 - end], after[after.length - 1 - end])
  )
    end++;
  return { start, end };
}

/** Takes over the DOM of an identical node. */
function adopt(old: LayoutNode, node: LayoutNode): boolean {
  if (old === node) return true;
  if (isText(old) || isText(node)) {
    if (!isText(old) || !isText(node) || old.text !== node.text) return false;
    node.dom = old.dom;
    return true;
  }
  if (!isSameElement(old, node) || old.style !== node.style) return false;
  if (old.children.length !== node.children.length) return false;
  if (!old.children.every((child, i) => adopt(child, node.children[i]))) return false;
  node.dom = old.dom;
  return true;
}

function update(old: LayoutNode, node: LayoutNode): boolean {
  if (isText(old) || isText(node)) {
    if (!isText(old) || !isText(node)) return false;
    replaceText(old.dom!, old.text, node.text);
    node.dom = old.dom;
    return true;
  }
  if (!isSameElement(old, node)) return false;
  node.dom = old.dom!;
  if (old.style !== node.style) node.dom.style.cssText = node.style ?? '';
  patch(node.dom, old.children, node.children);
  return true;
}

const isSameElement = (a: LayoutElement, b: LayoutElement) =>
  a.tag === b.tag && a.className === b.className;

/** Replaces only the characters that differ. */
function replaceText(dom: Text, before: string, after: string) {
  const shared = Math.min(before.length, after.length);
  let start = 0;
  while (start < shared && before[start] === after[start]) start++;
  let end = 0;
  while (end < shared - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  dom.replaceData(start, before.length - start - end, after.slice(start, after.length - end));
}

function create(node: LayoutNode): Node {
  return isText(node) ? createText(node) : createElement(node);
}

function createText(node: LayoutText): Text {
  node.dom = document.createTextNode(node.text);
  return node.dom;
}

function createElement(node: LayoutElement): HTMLElement {
  node.dom = document.createElement(node.tag);
  if (node.className) node.dom.className = node.className;
  if (node.style) node.dom.style.cssText = node.style;
  if (node.className === 'md-bullet') node.dom.ariaHidden = 'true';
  node.dom.append(...node.children.map(create));
  return node.dom;
}
