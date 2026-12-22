import { isText, type LayoutElement, type LayoutNode, type LayoutText } from './layout.ts';

type Position = [node: Node, offset: number];

/** Keeps an element's DOM equal to a layout and maps between source offsets and DOM positions. */
export class View {
  private root: HTMLElement;
  private blocks: LayoutElement[] = [];

  constructor(root: HTMLElement) {
    this.root = root;
  }

  render(blocks: LayoutElement[]) {
    this.blocks = blocks;
    this.root.replaceChildren(...blocks.map(create));
  }

  /** Counts the source characters in front of a DOM position. */
  offsetAt(node: Node, offset: number): number {
    const range = document.createRange();
    range.setStart(this.root, 0);
    range.setEnd(node, offset);
    return range.toString().length;
  }

  positionAt(offset: number): Position {
    let position: Position = [this.root, 0];
    const visit = (node: LayoutNode) => {
      if (isText(node)) {
        if (offset >= node.from && offset <= node.from + node.text.length)
          position = [node.dom!, offset - node.from];
      } else if (node.tag === 'br') {
        if (offset === node.from) position = [node.dom!.parentNode!, 0];
      } else if (!/md-(hidden|syntax)/.test(node.className)) node.children.forEach(visit);
    };
    this.blocks.forEach(visit);
    return position;
  }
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
