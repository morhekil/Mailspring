import type { Command, Edit, Selection } from './edits.ts';
import type { MarkdownDocument, MarkdownElement, MarkdownNode } from './parser.ts';

type ListItem = MarkdownElement & { kind: 'listItem' };

/** Starts the next list item, or ends the list on an empty one. */
export const enter: Command = (document, selection) => {
  const { source } = document;
  const { from, to } = ordered(selection);
  const path = pathTo(document, from);
  const items = path.filter((node) => node.kind === 'listItem');
  const item = items.at(-1);
  if (!item || from < item.children[0].to) return null;

  if (!source.slice(item.children[0].to, contentEnd(source, item)).trim()) {
    const parent = items.at(-2);
    const start = lineStart(source, item.from);
    const line = parent ? nextItem(source, parent) : endOfList(source, start, item);
    return insert(start, contentEnd(source, item), line);
  }
  const inCode = path.some(({ kind }) => kind === 'codeBlock');
  const line = inCode ? source.slice(item.from, contentStart(item)).replace(/./g, ' ') : null;
  return insert(
    from,
    to,
    `\n${line === null ? nextItem(source, item) : prefix(source, item) + line}`
  );
};

/** A blank line has to follow the list, or text typed next would continue its last item. */
function endOfList(source: string, start: number, item: ListItem): string {
  const before = prefix(source, item);
  const previous = source.slice(lineStart(source, start - 1), start);
  return start === 0 || !/[^\s>]/.test(previous) ? before : `${before.trimEnd()}\n${before}`;
}

function nextItem(source: string, item: ListItem): string {
  const [marker] = item.children;
  const space = source.slice(marker.to, contentStart(item)) || ' ';
  return prefix(source, item) + nextMarker(source, item) + space;
}

function nextMarker(source: string, { children: [marker], number }: ListItem): string {
  return source.slice(marker.from, marker.to).replace(/\d+/, String(number + 1));
}

/** What precedes an item's marker on its line, with the markers of outer items blanked out. */
function prefix(source: string, item: ListItem): string {
  return source.slice(lineStart(source, item.from), item.children[0].from).replace(/[^>\s]/g, ' ');
}

function contentStart({ children: [marker, space] }: ListItem): number {
  return space?.kind === 'indent' ? space.to : marker.to;
}

/** The end of an element without the line endings that follow it. */
function contentEnd(source: string, { from, to }: MarkdownNode): number {
  return from + source.slice(from, to).replace(/[\r\n][\s>]*$/, '').length;
}

function lineStart(source: string, offset: number): number {
  const before = source.slice(0, Math.max(offset, 0));
  return Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1;
}

/** The elements around an offset, from the outside in. */
function pathTo({ source, children }: MarkdownDocument, offset: number): MarkdownElement[] {
  const path: MarkdownElement[] = [];
  let nodes = children;
  for (;;) {
    const inside = nodes.findLast(
      (node): node is MarkdownElement =>
        'children' in node && node.from <= offset && offset <= contentEnd(source, node)
    );
    if (!inside) return path;
    path.push(inside);
    nodes = inside.children;
  }
}

function insert(from: number, to: number, text: string): Edit {
  const cursor = from + text.length;
  return { from, to, text, selection: { anchor: cursor, head: cursor } };
}

const ordered = ({ anchor, head }: Selection) => ({
  from: Math.min(anchor, head),
  to: Math.max(anchor, head),
});
