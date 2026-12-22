import { createBlock } from './blocks.ts';
import type { Block } from './blocks.ts';
import { trimSpace } from './inline.ts';
import type { Align, LeafKind, MarkdownLeaf } from './parser.ts';

/** Reads a delimiter row such as `|:-|-:|`. */
export function readAlignments(line: string): Align[] | null {
  const row = line.trim();
  // `- |` starts a list and a lone character is text.
  if (row.length < 2 || !/^[|:-][|:\- \t]*$/.test(row) || /^-[ \t]/.test(row)) return null;
  const cells = row.split('|').map((cell) => cell.trim());
  if (!cells[0]) cells.shift();
  if (!cells[cells.length - 1]) cells.pop();
  if (!cells.length || !cells.every((cell) => /^:?-+:?$/.test(cell))) return null;
  return cells.map((cell) => {
    if (cell.endsWith(':')) return cell.startsWith(':') ? 'center' : 'right';
    return cell.startsWith(':') ? 'left' : '';
  });
}

/**
 * Reads one table row. The mail drops cells beyond the last column, so they become a marker.
 * `cellCount` is 0 for a line without a pipe.
 */
export function readRow(source: string, from: number, to: number, align: Align[], header: boolean) {
  const block = createBlock('tableRow', from, { header });
  block.to = to;
  const leaves: MarkdownLeaf[] = [];
  const leaf = (kind: LeafKind, start: number, end: number) => {
    if (end > start) leaves.push({ kind, from: start, to: end });
  };

  const rowEnd = trimSpace(source, from, to);
  const cells = splitCells(source, from, rowEnd);
  let position = from;
  cells.slice(0, align.length).forEach((cell, column) => {
    const contentTo = trimSpace(source, cell.from, cell.to);
    let contentFrom = cell.from;
    while (contentFrom < contentTo && ' \t'.includes(source[contentFrom])) contentFrom++;
    leaf('marker', position, cell.from);
    leaf('space', cell.from, contentFrom);
    block.children.push(createCell(contentFrom, contentTo, align[column], cell.escapes));
    for (const escape of cell.escapes) leaf('marker', escape, escape + 1);
    leaf('space', contentTo, cell.to);
    position = cell.to;
  });
  leaf('marker', position, rowEnd);
  leaf('space', rowEnd, to);
  return { block, leaves, cellCount: source.slice(from, to).includes('|') ? cells.length : 0 };
}

interface Cell {
  from: number;
  to: number;
  /** Positions of the backslashes in front of a pipe. */
  escapes: number[];
}

/** A backslash keeps the pipe after it in the cell, even inside inline code. */
function splitCells(source: string, from: number, to: number): Cell[] {
  const cells: Cell[] = [];
  let cell: Cell = { from, to, escapes: [] };
  for (let position = from; position < to; position++) {
    if (source[position] !== '|') continue;
    if (position > from && source[position - 1] === '\\') {
      cell.escapes.push(position - 1);
      continue;
    }
    cell.to = position;
    // A pipe at the edge of the row starts or ends it without adding a cell.
    if (position > from) cells.push(cell);
    cell = { from: position + 1, to, escapes: [] };
  }
  if (cell.from < to) cells.push(cell);
  return cells;
}

function createCell(from: number, to: number, align: Align, escapes: number[]): Block {
  const cell = createBlock('tableCell', from, { align });
  cell.to = to;
  let start = from;
  for (const end of [...escapes, to]) {
    if (end > start) cell.segments.push({ from: start, to: end, end });
    start = end + 1;
  }
  return cell;
}
