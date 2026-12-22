import type { MarkdownDocument, MarkdownLeaf, MarkdownNode } from './parser.ts';
import type { Range } from './reveal.ts';

const graphemes = new Intl.Segmenter();

/**
 * What a deletion with a cursor removes. The browser's `target` ends at the nearest visible text,
 * so it can take in hidden Markdown and other lines, and next to a table it is empty. A deletion
 * therefore stays in its line, and at the edge of the line takes only the line ending.
 */
export function deletedRange(
  document: MarkdownDocument,
  cursor: number,
  inputType: string,
  target: Range
): Range {
  const { source, children } = document;
  if (inputType.endsWith('Forward')) {
    const [text] = source.slice(cursor, target.to).match(/^[^\r\n]*/)!;
    const to = cursor + (text.length || characterAfter(source, cursor).length);
    return besideHiddenSyntax(children, { from: cursor, to }, cursor);
  }
  const [text] = source.slice(target.from, cursor).match(/[^\r\n]*$/)!;
  const isCharacter = !text || inputType === 'deleteContentBackward';
  const { length } = isCharacter ? characterBefore(source, cursor) : text;
  return besideHiddenSyntax(children, { from: cursor - length, to: cursor }, cursor);
}

const characterAfter = (source: string, cursor: number): string =>
  graphemes.segment(source).containing(cursor)?.segment ?? '';

/** Like the browser, takes a whole emoji but only the last sign of a syllable. */
function characterBefore(source: string, cursor: number): string {
  const character = graphemes.segment(source).containing(cursor - 1)?.segment ?? '';
  const isWhole = /\r|\p{Regional_Indicator}|\p{Extended_Pictographic}|\u20e3/u.test(character);
  return isWhole ? character : ([...character].at(-1) ?? '');
}

const inlineKinds = /^(strong|emphasis|strikethrough|code|link|escape)$/;

/**
 * Takes an inline element whose syntax is hidden together with all of its text, or stops beside
 * it. The syntax of an element that touches the cursor shows, and is deleted like other text.
 */
function besideHiddenSyntax(nodes: MarkdownNode[], range: Range, cursor: number): Range {
  for (const node of nodes) {
    if (!('children' in node) || node.to <= range.from || node.from >= range.to) continue;
    const isTouched = node.from <= cursor && node.to >= cursor;
    const texts = leavesOf(node).filter(({ kind }) => kind === 'text');
    if (isTouched || !texts.length || !inlineKinds.test(node.kind))
      range = besideHiddenSyntax(node.children, range, cursor);
    else if (range.from <= texts[0].from && range.to >= texts.at(-1)!.to)
      range = { from: Math.min(range.from, node.from), to: Math.max(range.to, node.to) };
    else if (node.to < cursor) range = { ...range, from: node.to };
    else range = { ...range, to: node.from };
  }
  return range;
}

const leavesOf = (node: MarkdownNode): MarkdownLeaf[] =>
  'children' in node ? node.children.flatMap(leavesOf) : [node];
