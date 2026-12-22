import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { cursorAt, replacement, type Edit, type Selection } from '../edits.ts';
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

  edit(from: number, to: number, text: string, run = '', changesLevel?: true) {
    const edit: Edit = { ...replacement({ from, to }, text), changesLevel };
    this.history.record(this.source, edit, this.selection, run);
    this.apply(edit);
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

test('a change of the quote level is a step of its own among other deletions', () => {
  const draft = new Draft('\n> > |a');
  draft.edit(3, 5, '', 'deleteContentBackward', true);
  draft.edit(1, 3, '', 'deleteContentBackward', true);
  draft.backspace(1);
  assert.equal(draft.state, '|a');
  assert.equal(draft.undo(), '\n|a');
  assert.equal(draft.undo(), '\n> |a');
  assert.equal(draft.undo(), '\n> > |a');
});
