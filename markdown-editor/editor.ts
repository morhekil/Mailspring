import { copiedRange, pastedFiles, pastedText } from './clipboard.ts';
import { backspace, deleteForward, enter, lineBreak } from './commands.ts';
import {
  cursorAt,
  rangeOf,
  replacement,
  type Command,
  type Edit,
  type Selection,
} from './edits.ts';
import { layout } from './layout.ts';
import { parse, type MarkdownDocument } from './parser.ts';
import type { Range } from './reveal.ts';
import { View } from './view.ts';

export interface EditorOptions {
  source: string;
  /** The accessible name of the text box. */
  label: string;
  spellcheck: boolean;
  readOnly: boolean;
  /** Called synchronously after each edit, including undo and redo. */
  onChange(document: MarkdownDocument): void;
  /** Called once per paste or drop that carries files. */
  onFiles(files: File[]): void;
}

export interface Editor {
  getDocument(): MarkdownDocument;
  focus(): void;
  focusEnd(): void;
  setReadOnly(readOnly: boolean): void;
  setSpellcheck(spellcheck: boolean): void;
  /** Replaces the draft without reporting a change, and clears the history. */
  replaceDocument(source: string): void;
  destroy(): void;
}

/** Commands by the `inputType` of `beforeinput` events. */
const inputCommands: Record<string, Command> = {
  insertParagraph: enter,
  insertLineBreak: lineBreak,
  deleteContentBackward: backspace,
  deleteContentForward: deleteForward,
};

export function mount(element: HTMLElement, options: EditorOptions): Editor {
  const root = document.createElement('div');
  root.className = 'md-editor';
  root.contentEditable = 'true';
  root.spellcheck = options.spellcheck;
  root.setAttribute('role', 'textbox');
  root.setAttribute('aria-multiline', 'true');
  root.setAttribute('aria-label', options.label);
  element.append(root);

  const view = new View(root);
  let current = parse(options.source);
  let selection: Selection = { anchor: 0, head: 0 };
  let focused = false;
  let readOnly = options.readOnly;
  view.render(layout(current));

  /** Follows the browser's selection while it is inside the editor. */
  function readSelection() {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = document.getSelection()!;
    if (!root.contains(anchorNode) || !root.contains(focusNode)) return;
    selection = {
      anchor: view.offsetAt(anchorNode!, anchorOffset),
      head: view.offsetAt(focusNode!, focusOffset),
    };
    reveal();
  }

  function reveal() {
    view.reveal({ ranges: [rangeOf(selection)], focused, readOnly });
  }

  function select(next: Selection) {
    selection = next;
    reveal();
    const { anchor, head } = selection;
    document.getSelection()!.setBaseAndExtent(...view.positionAt(anchor), ...view.positionAt(head));
  }

  function apply(edit: Edit | null) {
    if (!edit || (edit.from === edit.to && !edit.text)) return;
    const { source } = current;
    current = parse(source.slice(0, edit.from) + edit.text + source.slice(edit.to));
    view.render(layout(current));
    select(edit.selection);
    options.onChange(current);
  }

  /** Puts the selected source on a clipboard, and returns the range it took. */
  function copyTo(data: DataTransfer): Range | null {
    if (selection.anchor === selection.head) return null;
    const range = copiedRange(current, rangeOf(selection));
    data.clearData();
    data.setData('text/plain', current.source.slice(range.from, range.to));
    return range;
  }

  // Every change goes through the source. The browser never edits the text itself.
  root.addEventListener('beforeinput', (event) => {
    if (event.isComposing) return;
    event.preventDefault();
    readSelection();
    if (readOnly) return;
    apply(editFor(event));
  });

  function editFor(event: InputEvent): Edit | null {
    const { inputType } = event;
    const selected = rangeOf(selection);
    const isCursor = selected.from === selected.to;
    const isDeletion = inputType.startsWith('delete');
    if (isDeletion && !isCursor) return replacement(selected, '');
    const edit = inputCommands[inputType]?.(current, selection);
    if (edit) return edit;
    if (isDeletion) return replacement(targetOf(event), '');
    if (inputType === 'insertParagraph' || inputType === 'insertLineBreak')
      return replacement(selected, '\n');
    const text = event.data ?? event.dataTransfer?.getData('text/plain');
    return text ? replacement(inputType === 'insertText' ? selected : targetOf(event), text) : null;
  }

  /** The range that the browser would change, which differs from the selection for a word. */
  function targetOf(event: InputEvent): Range {
    const [target] = event.getTargetRanges();
    if (!target) return rangeOf(selection);
    return {
      from: view.offsetAt(target.startContainer, target.startOffset),
      to: view.offsetAt(target.endContainer, target.endOffset),
    };
  }

  root.addEventListener('copy', (event) => {
    if (copyTo(event.clipboardData!)) event.preventDefault();
  });
  root.addEventListener('cut', (event) => {
    event.preventDefault();
    const range = copyTo(event.clipboardData!);
    if (range && !readOnly) apply(replacement(range, ''));
  });
  root.addEventListener('paste', (event) => {
    event.preventDefault();
    if (!readOnly) receive(event.clipboardData!, rangeOf(selection));
  });

  /** Hands files to the host, or puts text in place of a range. */
  function receive(data: DataTransfer, range: Range) {
    const files = pastedFiles(data);
    if (files.length) return options.onFiles(files);
    const text = pastedText(data);
    if (text) apply(replacement(range, text));
  }

  let dragged: Range | null = null;
  root.addEventListener('dragstart', (event) => {
    dragged = copyTo(event.dataTransfer!);
  });
  root.addEventListener('dragend', () => {
    dragged = null;
  });
  root.addEventListener('drop', (event) => {
    event.preventDefault();
    if (readOnly) return;
    const point = document.caretPositionFromPoint(event.clientX, event.clientY);
    if (!point || !root.contains(point.offsetNode)) return;
    const at = view.offsetAt(point.offsetNode, point.offset);
    if (dragged && event.dataTransfer!.dropEffect !== 'copy') move(dragged, at);
    else receive(event.dataTransfer!, { from: at, to: at });
    // `dragend` does not get here if the edit replaced the node that was dragged.
    dragged = null;
  });

  /** Moves a range to an offset outside it, and keeps it selected. */
  function move({ from, to }: Range, at: number) {
    if (at >= from && at <= to) return;
    const { source } = current;
    const text = source.slice(from, to);
    const start = at < from ? at : at - text.length;
    apply({
      from: Math.min(from, at),
      to: Math.max(to, at),
      text: at < from ? text + source.slice(at, from) : source.slice(to, at) + text,
      selection: { anchor: start, head: start + text.length },
    });
  }

  root.addEventListener('focus', () => {
    focused = true;
    reveal();
  });
  root.addEventListener('blur', () => {
    focused = false;
    reveal();
  });
  document.addEventListener('selectionchange', readSelection);

  return {
    getDocument: () => current,
    focus: () => root.focus(),
    focusEnd() {
      root.focus();
      select(cursorAt(current.to));
    },
    setReadOnly(value) {
      readOnly = value;
      root.contentEditable = String(!readOnly);
      reveal();
    },
    setSpellcheck(spellcheck) {
      root.spellcheck = spellcheck;
    },
    replaceDocument(source) {
      current = parse(source);
      view.render(layout(current));
    },
    destroy() {
      document.removeEventListener('selectionchange', readSelection);
      root.remove();
    },
  };
}
