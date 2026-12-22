import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backspace, deleteForward, enter, lineBreak, quoteMark } from '../commands.ts';
import { cursorAt, replacement, type Command, type Edit } from '../edits.ts';
import { parse, type MarkdownNode } from '../parser.ts';

/** A draft as the writer sees it: lines at a quote level, and a cursor in the text of one. */
interface Draft {
  lines: { level: number; text: string }[];
  row: number;
  column: number;
}

/** What a key does to a draft, stated without any Markdown. */
type Rule = (draft: Draft) => Draft;

const replaceLines = (draft: Draft, from: number, count: number, ...lines: Draft['lines']) => ({
  ...draft,
  lines: draft.lines.toSpliced(from, count, ...lines),
});

const splitLine =
  (levelBelow: (level: number) => number): Rule =>
  (draft) => {
    const { row, column } = draft;
    const { level, text } = draft.lines[row];
    const above = { level, text: text.slice(0, column) };
    const below = { level: levelBelow(level), text: text.slice(column) };
    return { ...replaceLines(draft, row, 1, above, below), row: row + 1, column: 0 };
  };

const joinWithNext: Rule = (draft) => {
  const { row, lines } = draft;
  const [line, next] = lines.slice(row);
  if (!next) return draft;
  const joined = { level: line.level, text: line.text + next.text };
  return { ...replaceLines(draft, row, 2, joined), column: line.text.length };
};

const rules: Record<string, [Command, typed: string, Rule]> = {
  Enter: [
    enter,
    '\n',
    (draft) => {
      const { level, text } = draft.lines[draft.row];
      if (text || !level) return splitLine((same) => same)(draft);
      const left = replaceLines(draft, draft.row, 1, { level: level - 1, text });
      if (level > 1 || !draft.lines[draft.row - 1]?.level) return left;
      return { ...replaceLines(left, draft.row, 0, { level: 0, text: '' }), row: draft.row + 1 };
    },
  ],
  'Shift+Enter': [lineBreak, '\n', splitLine(() => 0)],
  Backspace: [
    backspace,
    '',
    (draft) => {
      const { row, column, lines } = draft;
      const { level, text } = lines[row];
      if (column) {
        const rest = text.slice(0, column - 1) + text.slice(column);
        return { ...replaceLines(draft, row, 1, { level, text: rest }), column: column - 1 };
      }
      if (level > (lines[row - 1]?.level ?? 0))
        return replaceLines(draft, row, 1, { level: level - 1, text });
      return row ? joinWithNext({ ...draft, row: row - 1 }) : draft;
    },
  ],
  Delete: [
    deleteForward,
    '',
    (draft) => {
      const { row, column, lines } = draft;
      const { level, text } = lines[row];
      if (column === text.length) return joinWithNext(draft);
      const rest = text.slice(0, column) + text.slice(column + 1);
      return replaceLines(draft, row, 1, { level, text: rest });
    },
  ],
  '>': [
    quoteMark,
    '>',
    (draft) => {
      const { row, column, lines } = draft;
      const { level, text } = lines[row];
      if (!column) return replaceLines(draft, row, 1, { level: level + 1, text });
      const longer = `${text.slice(0, column)}>${text.slice(column)}`;
      return { ...replaceLines(draft, row, 1, { level, text: longer }), column: column + 1 };
    },
  ],
};

/** Reads the level of each line off its markers. */
function read(source: string, cursor: number): Draft {
  const lines = source.split('\n').map((line) => {
    const [markers] = line.match(/^(?:> ?)*/)!;
    return { level: markers.split('>').length - 1, text: line.slice(markers.length) };
  });
  const before = source.slice(0, cursor).split('\n');
  const { text } = lines[before.length - 1];
  const lineLength = source.split('\n')[before.length - 1].length;
  const column = before.at(-1)!.length - (lineLength - text.length);
  return { lines, row: before.length - 1, column };
}

/** What a key does if no command handles it. */
function ordinary(source: string, cursor: number, key: string, typed: string): Edit {
  const from = key === 'Backspace' ? Math.max(cursor - 1, 0) : cursor;
  const to = key === 'Delete' ? Math.min(cursor + 1, source.length) : cursor;
  return replacement({ from, to }, typed);
}

const forms = ['', '>', '> ', '> > ', '#', '> #', '>#', '> > #'];

/** Every draft of four lines at levels 0 to 2, with and without text and spaces. */
function* drafts(): Generator<string[]> {
  for (let i = 0; i < forms.length ** 4; i++)
    yield ['A', 'B', 'C', 'D'].map((letter, row) =>
      forms[Math.floor(i / forms.length ** row) % forms.length].replace('#', letter)
    );
}

/** The quote level of each letter in the tree. */
function levels(source: string): Map<string, number> {
  const found = new Map<string, number>();
  const visit = (node: MarkdownNode, level: number) => {
    if ('children' in node)
      for (const child of node.children) visit(child, level + Number(node.kind === 'blockquote'));
    else
      for (const [letter] of source.slice(node.from, node.to).matchAll(/[A-D]/g))
        found.set(letter, level);
  };
  for (const node of parse(source).children) visit(node, 0);
  return found;
}

test('the level of every line is the number of its markers', () => {
  for (const lines of drafts()) {
    const source = lines.join('\n');
    for (const [letter, level] of levels(source))
      assert.equal(
        level,
        lines.find((line) => line.includes(letter))!.split('>').length - 1,
        `${letter} in ${JSON.stringify(source)}`
      );
  }
});

for (const [key, [command, typed, rule]] of Object.entries(rules))
  test(`${key} follows its rule on every line of every small draft`, () => {
    let places = 0;
    for (const lines of drafts()) {
      const source = lines.join('\n');
      const document = parse(source);
      let end = -1;
      for (const line of lines) {
        end += line.length + 1;
        for (const cursor of /[A-D]/.test(line) ? [end - 1, end] : [end]) {
          const edit = command(document, cursorAt(cursor)) ?? ordinary(source, cursor, key, typed);
          const result = source.slice(0, edit.from) + edit.text + source.slice(edit.to);
          assert.deepEqual(
            read(result, edit.selection.head),
            rule(read(source, cursor)),
            JSON.stringify(`${source.slice(0, cursor)}|${source.slice(cursor)}`)
          );
          places++;
        }
      }
    }
    assert.equal(places, 24_576);
  });
