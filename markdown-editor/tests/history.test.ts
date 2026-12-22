import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { cursorAt, rangeOf, replacement, type Edit, type Selection } from '../edits.ts';
import { History } from '../history.ts';

/** A text whose edits are recorded. States are written with `|` at the cursor, `^` at the anchor. */
class Draft {
  source: string;
  selection: Selection;
  private history = new History();

  constructor(state: string) {
    const head = state.replace('^', '').indexOf('|');
    const anchor = state.includes('^') ? state.replace('|', '').indexOf('^') : head;
    this.source = state.replace(/[\^|]/g, '');
    this.selection = { anchor, head };
  }

  edit(from: number, to: number, text: string, run = '') {
    const edit = replacement({ from, to }, text);
    this.history.record(this.source, edit, this.selection, run);
    this.apply(edit);
  }

  /** Continues a quote, or another line break. */
  lineBreak(text = '\n> ') {
    const { from, to } = rangeOf(this.selection);
    const edit: Edit = { ...replacement({ from, to }, text), isLineBreak: true };
    this.history.record(this.source, edit, this.selection, 'insertParagraph');
    this.apply(edit);
  }

  /** Removes the line break before the cursor, if it was made last. */
  removeLineBreak(): string {
    const edit = this.history.removeLineBreak(this.selection);
    if (!edit) return 'nothing';
    this.history.record(this.source, edit, this.selection, 'deleteContentBackward');
    return this.apply(edit);
  }

  type(text: string) {
    for (const character of text) {
      const { anchor, head } = this.selection;
      this.edit(Math.min(anchor, head), Math.max(anchor, head), character, 'insertText');
    }
  }

  backspace(count: number) {
    for (; count; count--)
      this.edit(this.selection.head - 1, this.selection.head, '', 'deleteContentBackward');
  }

  deleteForward(count: number) {
    for (; count; count--)
      this.edit(this.selection.head, this.selection.head + 1, '', 'deleteContentForward');
  }

  undo = () => this.apply(this.history.undo());
  redo = () => this.apply(this.history.redo());

  private apply(edit: Edit | null) {
    if (!edit) return this.state;
    this.source = this.source.slice(0, edit.from) + edit.text + this.source.slice(edit.to);
    this.selection = edit.selection;
    return this.state;
  }

  get state(): string {
    const { anchor, head } = this.selection;
    const marks: [number, string][] = [[head, '|']];
    if (anchor !== head) marks.push([anchor, '^']);
    return marks
      .sort(([a], [b]) => b - a)
      .reduce((text, [at, mark]) => text.slice(0, at) + mark + text.slice(at), this.source);
  }
}

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
});

test('typing without a pause is one step', () => {
  const draft = new Draft('Hi|!');
  draft.type(' there');
  assert.equal(draft.state, 'Hi there|!');
  assert.equal(draft.undo(), 'Hi|!');
  assert.equal(draft.undo(), 'Hi|!');
  assert.equal(draft.redo(), 'Hi there|!');
  assert.equal(draft.redo(), 'Hi there|!');
});

test('a pause starts a new step', () => {
  const draft = new Draft('|');
  draft.type('one');
  mock.timers.tick(999);
  draft.type(' two');
  mock.timers.tick(1001);
  draft.type(' three');
  assert.equal(draft.undo(), 'one two|');
  assert.equal(draft.undo(), '|');
});

test('moving the cursor starts a new step', () => {
  const draft = new Draft('|');
  draft.type('ac');
  draft.selection = cursorAt(1);
  draft.type('b');
  assert.equal(draft.undo(), 'a|c');
  assert.equal(draft.undo(), '|');
});

test('typing over a selection brings the selected text back', () => {
  const draft = new Draft('a |word^ b');
  draft.type('new');
  assert.equal(draft.state, 'a new| b');
  assert.equal(draft.undo(), 'a |word^ b');
  assert.equal(draft.redo(), 'a new| b');
});

test('deleted characters come back together, in order', () => {
  const draft = new Draft('one two| three');
  draft.backspace(4);
  assert.equal(draft.state, 'one| three');
  draft.deleteForward(3);
  assert.equal(draft.state, 'one|ree');
  assert.equal(draft.undo(), 'one| three');
  assert.equal(draft.undo(), 'one two| three');
  draft.redo();
  assert.equal(draft.redo(), 'one|ree');
});

test('text that was typed and then deleted can be brought back', () => {
  const draft = new Draft('|');
  draft.type('gone');
  draft.backspace(4);
  assert.equal(draft.undo(), 'gone|');
  assert.equal(draft.undo(), '|');
});

test('an edit that is not typing is a step of its own', () => {
  const draft = new Draft('|');
  draft.type('a');
  draft.edit(1, 1, '**b**');
  draft.edit(6, 6, '**c**');
  draft.type('d');
  assert.equal(draft.undo(), 'a**b****c**|');
  assert.equal(draft.undo(), 'a**b**|');
  assert.equal(draft.undo(), 'a|');
  assert.equal(draft.undo(), '|');
});

test('an edit after undoing discards the undone steps', () => {
  const draft = new Draft('|');
  draft.type('one');
  draft.undo();
  draft.type('two');
  assert.equal(draft.redo(), 'two|');
  assert.equal(draft.undo(), '|');
});

test('typing after an undo does not join the step before it', () => {
  const draft = new Draft('|');
  draft.type('a');
  draft.edit(1, 1, ' pasted');
  draft.undo();
  draft.type('b');
  assert.equal(draft.undo(), 'a|');
});

test('line breaks are removed one by one, back to where the first was made', () => {
  const draft = new Draft('> a| b');
  draft.lineBreak();
  draft.lineBreak();
  assert.equal(draft.removeLineBreak(), '> a\n> | b');
  draft.lineBreak();
  assert.equal(draft.removeLineBreak(), '> a\n> | b');
  assert.equal(draft.removeLineBreak(), '> a| b');
  assert.equal(draft.removeLineBreak(), 'nothing');
  assert.equal(draft.undo(), '> a\n> \n> | b');
});

test('a line break cannot be removed after another edit, undo or redo', () => {
  const draft = new Draft('> a|');
  draft.lineBreak();
  draft.type('b');
  draft.backspace(1);
  assert.equal(draft.removeLineBreak(), 'nothing');
  draft.lineBreak();
  draft.undo();
  draft.redo();
  assert.equal(draft.removeLineBreak(), 'nothing');
});

test('a line break cannot be removed from another place', () => {
  const draft = new Draft('> a|');
  draft.lineBreak();
  draft.selection = cursorAt(1);
  assert.equal(draft.removeLineBreak(), 'nothing');
  draft.selection = cursorAt(6);
  assert.equal(draft.removeLineBreak(), '> a|');
});

test('removing a line break leaves the text that it replaced out', () => {
  const draft = new Draft('> a^b|c');
  draft.lineBreak();
  assert.equal(draft.removeLineBreak(), '> a|c');
});
