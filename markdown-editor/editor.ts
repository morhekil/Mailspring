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
  view.render(layout(current));

  function readSelection(): Selection {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = document.getSelection()!;
    return {
      anchor: view.offsetAt(anchorNode!, anchorOffset),
      head: view.offsetAt(focusNode!, focusOffset),
    };
  }

  function select({ anchor, head }: Selection) {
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
    const { anchor, head } = readSelection();
    replace(Math.min(anchor, head), Math.max(anchor, head), event.data ?? '');
  });

  return {
    getDocument: () => current,
    focus: () => root.focus(),
    focusEnd() {
      root.focus();
      select({ anchor: current.to, head: current.to });
    },
    setReadOnly(readOnly) {
      root.contentEditable = String(!readOnly);
    },
    setSpellcheck(spellcheck) {
      root.spellcheck = spellcheck;
    },
    replaceDocument(source) {
      current = parse(source);
      view.render(layout(current));
    },
    destroy: () => root.remove(),
  };
}
