import { isText, type LayoutElement, type LayoutNode, type LayoutText } from './layout.ts';
import { isRevealed, type RevealState } from './reveal.ts';

type Position = [node: Node, offset: number];

/** Keeps an element's DOM equal to a layout and maps between source offsets and DOM positions. */
export class View {
  private root: HTMLElement;
  private blocks: LayoutElement[] = [];
  private revealable: LayoutElement[] = [];
  private revealed = new Set<HTMLElement>();

  constructor(root: HTMLElement) {
    this.root = root;
  }

  render(blocks: LayoutElement[]) {
    patch(this.root, this.blocks, blocks);
    this.blocks = blocks;
    this.revealable = [];
    const collect = (node: LayoutNode) => {
      if (isText(node)) return;
      if (node.reveal) this.revealable.push(node);
      node.children.forEach(collect);
    };
    blocks.forEach(collect);
  }

  /** Makes the next render rebuild the block at an offset, because the browser changed its DOM. */
  forget(offset: number) {
    const block = this.blockAt(offset);
    if (block) block.tag = '';
  }

  /**
   * Shows and hides syntax, and returns whether anything changed. Only classes change, so the
   * browser keeps its selection and its column for up and down.
   */
  reveal(state: RevealState): boolean {
    const revealed = new Set<HTMLElement>();
    for (const { dom, reveal } of this.revealable)
      if (isRevealed(reveal!, state)) revealed.add(dom!);
    const hidden = this.revealed.difference(revealed);
    const shown = revealed.difference(this.revealed);
    for (const dom of hidden) dom.classList.remove('md-on');
    for (const dom of shown) dom.classList.add('md-on');
    this.revealed = revealed;
    return hidden.size + shown.size > 0;
  }

  /** Counts the source characters in front of a DOM position. */
  offsetAt(node: Node, offset: number): number {
    const range = document.createRange();
    range.setStart(this.root, 0);
    range.setEnd(node, offset);
    return range.toString().length;
  }

  /**
   * The visible DOM position for a source offset. Between two texts it prefers content over
   * syntax, and the end of a text over the start of the next one, so that an input method
   * composes inside the element that the cursor is in. An offset in hidden text gets the nearest
   * position on its line.
   */
  positionAt(offset: number): Position {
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
    const block = this.blockAt(offset);
    if (block) visit(block, true, false);
    return best ?? after ?? before ?? [this.root, 0];
  }

  /** Whether no text between two offsets shows. */
  isHidden(from: number, to: number): boolean {
    const hides = (node: LayoutNode): boolean =>
      isText(node)
        ? node.from >= to || node.from + node.text.length <= from
        : !this.isShown(node) || node.children.every(hides);
    return this.blocks.every(hides);
  }

  private blockAt = (offset: number) => this.blocks.findLast(({ from }) => from <= offset);

  private isShown({ className, dom }: LayoutElement): boolean {
    if (className.includes('md-hidden')) return false;
    return !className.includes('md-syntax') || this.revealed.has(dom!);
  }
}

const childIndex = (node: Node) => Array.prototype.indexOf.call(node.parentNode!.childNodes, node);

/**
 * Turns the children `before` into `after`, reusing DOM nodes. Unchanged nodes stay in place, which
 * keeps the browser's spelling marks and the selection inside them.
 */
function patch(parent: Node, before: LayoutNode[], after: LayoutNode[]) {
  const shared = Math.min(before.length, after.length);
  let start = 0;
  while (start < shared && adopt(before[start], after[start])) start++;
  let end = 0;
  while (
    end < shared - start &&
    adopt(before[before.length - 1 - end], after[after.length - 1 - end])
  )
    end++;
  const removed = before.slice(start, before.length - end);
  const next = end ? before[before.length - end].dom! : null;
  for (const [i, node] of after.slice(start, after.length - end).entries()) {
    const old = removed[i];
    if (!old) parent.insertBefore(create(node), next);
    else if (!update(old, node)) parent.replaceChild(create(node), old.dom!);
  }
  for (const old of removed.slice(after.length - end - start)) old.dom!.remove();
}

/** Takes over the DOM of an identical node. */
function adopt(old: LayoutNode, node: LayoutNode): boolean {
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
