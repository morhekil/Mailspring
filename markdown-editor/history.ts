import type { Edit, Selection } from './edits.ts';

/** One undo step: `inserted` stands at `from` in place of `removed`. */
interface Step {
  from: number;
  removed: string;
  inserted: string;
  before: Selection;
  after: Selection;
}

/** A pause longer than this ends a run of typing, so undo does not take back minutes of work. */
const longestPause = 1000;

/** What each of these inputs does one character at a time is undone together. */
const runs = ['insertText', 'deleteContentBackward', 'deleteContentForward'];

export class History {
  private done: Step[] = [];
  private undone: Step[] = [];
  private lastInput = '';
  private lastTime = 0;

  /** Takes an edit that is about to change `source`, and the `inputType` that caused it. */
  record(source: string, edit: Edit, before: Selection, input: string) {
    const last = this.done[this.done.length - 1];
    const continues =
      !edit.changesLevel &&
      runs.includes(input) &&
      input === this.lastInput &&
      Date.now() - this.lastTime <= longestPause &&
      isSame(before, last.after);
    if (continues) extend(last, source, edit);
    else {
      const { from, to, text, selection } = edit;
      const removed = source.slice(from, to);
      this.done.push({ from, removed, inserted: text, before, after: selection });
    }
    this.undone = [];
    this.lastInput = edit.changesLevel ? '' : input;
    this.lastTime = Date.now();
  }

  undo(): Edit | null {
    const step = this.done.pop();
    if (!step) return null;
    this.undone.push(step);
    this.lastInput = '';
    const { from, removed, inserted, before } = step;
    return { from, to: from + inserted.length, text: removed, selection: before };
  }

  redo(): Edit | null {
    const step = this.undone.pop();
    if (!step) return null;
    this.done.push(step);
    const { from, removed, inserted, after } = step;
    return { from, to: from + removed.length, text: inserted, selection: after };
  }
}

const isSame = (a: Selection, b: Selection) => a.anchor === b.anchor && a.head === b.head;

/** Adds an edit that touches the text a step inserted, on either side or inside. */
function extend(step: Step, source: string, { from, to, text, selection }: Edit) {
  const end = step.from + step.inserted.length;
  step.removed =
    source.slice(from, step.from) + step.removed + source.slice(Math.max(from, end), to);
  step.inserted =
    step.inserted.slice(0, Math.max(0, from - step.from)) +
    text +
    step.inserted.slice(Math.max(0, to - step.from));
  step.from = Math.min(step.from, from);
  step.after = selection;
}
