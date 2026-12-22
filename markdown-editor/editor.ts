import { layout } from './layout.ts';
import { parse, type MarkdownDocument } from './parser.ts';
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

/** Offsets into the source. `head` is the end that moves when the selection is extended. */
interface Selection {
  anchor: number;
  head: number;
}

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
    const { anchor, head } = selection;
    const range = { from: Math.min(anchor, head), to: Math.max(anchor, head) };
    view.reveal({ ranges: [range], focused, readOnly });
  }

  function select(next: Selection) {
    selection = next;
    reveal();
    const { anchor, head } = selection;
    document.getSelection()!.setBaseAndExtent(...view.positionAt(anchor), ...view.positionAt(head));
  }

  function replace(from: number, to: number, text: string) {
    const { source } = current;
    current = parse(source.slice(0, from) + text + source.slice(to));
    view.render(layout(current));
    select({ anchor: from + text.length, head: from + text.length });
    options.onChange(current);
  }

  root.addEventListener('beforeinput', (event) => {
    if (event.inputType !== 'insertText') return;
    event.preventDefault();
    readSelection();
    const { anchor, head } = selection;
    replace(Math.min(anchor, head), Math.max(anchor, head), event.data ?? '');
  });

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
      select({ anchor: current.to, head: current.to });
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
