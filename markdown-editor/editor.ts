import { copiedRange, highlightedRange, pastedFiles, pastedText } from './clipboard.ts';
import {
  backspace,
  deleteForward,
  enter,
  keyCommands,
  lineBreak,
  quoteMark,
  linePrefix,
  lineStart,
} from './commands.ts';
import { deletedRange } from './deletion.ts';
import {
  cursorAt,
  rangeOf,
  replacement,
  type Command,
  type Edit,
  type Selection,
} from './edits.ts';
import { History } from './history.ts';
import { InlineParseCache } from './inline.ts';
import { parse, type MarkdownDocument } from './parser.ts';
import type { Range, RevealState } from './reveal.ts';
import { View } from './view.ts';

const isMac = /Mac/.test(navigator.platform);

/** Ctrl+K and other Ctrl keys already edit text on a Mac. */
const hasCommandKey = ({ metaKey, ctrlKey }: KeyboardEvent) =>
  metaKey !== ctrlKey && (metaKey || !isMac);

/** Keys that go to an edge of the draft, or to the edge of the line in a direction. */
const jumps: Record<string, 'start' | 'end' | 'backward' | 'forward' | 'left' | 'right'> = {
  'Meta+ArrowUp': 'start',
  'Control+Home': 'start',
  'Meta+ArrowDown': 'end',
  'Control+End': 'end',
  // On a Mac, the browser would scroll for these two and leave the cursor behind.
  Home: 'backward',
  End: 'forward',
  'Meta+ArrowLeft': 'left',
  'Meta+ArrowRight': 'right',
  ...(isMac && { 'Control+a': 'backward', 'Control+e': 'forward' }),
};

const selectedNodes = () => {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = document.getSelection()!;
  return [anchorNode, anchorOffset, focusNode, focusOffset] as const;
};

/** Chromium stops the cursor on both sides of a table, where the text next to it has a stop too. */
const isBesideTable = (node: Node, offset: number) =>
  [offset - 1, offset].some((i) => node.childNodes[i]?.nodeName === 'TABLE');

/** The elements that hold inline syntax next to the text it belongs to. */
const inlineElements = 'strong, em, s, code, span';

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
  deleteWordBackward: backspace,
  deleteSoftLineBackward: backspace,
  deleteHardLineBackward: backspace,
  deleteContentForward: deleteForward,
  deleteWordForward: deleteForward,
  deleteSoftLineForward: deleteForward,
  deleteHardLineForward: deleteForward,
};

export function mount(element: HTMLElement, options: EditorOptions): Editor {
  const root = document.createElement('div');
  root.className = 'md-editor';
  // Keeps the focus while the draft is locked, so that the writer can go on afterwards.
  root.tabIndex = 0;
  root.spellcheck = options.spellcheck;
  root.setAttribute('role', 'textbox');
  root.setAttribute('aria-multiline', 'true');
  root.setAttribute('aria-label', options.label);
  element.append(root);

  let view = new View(root);
  const inlineCache = new InlineParseCache();
  let current = parse(options.source, inlineCache);
  let history = new History();
  let selection: Selection = { anchor: 0, head: 0 };
  let focused = false;
  let readOnly = options.readOnly;
  view.render(current);
  applyReadOnly();

  function applyReadOnly() {
    root.contentEditable = String(!readOnly);
    root.ariaReadOnly = String(readOnly);
  }

  /** The range that an input method is replacing. */
  let composition: Range | null = null;

  /**
   * Makes the browser stop composing, because it writes to the page until then. The composed text
   * stays, as it does before a click, unless the draft that it belongs to goes away.
   */
  function endComposition(isKept = true) {
    if (!composition) return;
    if (!isKept) {
      view.forget(composition.from);
      composition = null;
    }
    root.blur();
    root.focus({ preventScroll: true });
  }

  /** Where the page shows `selection`, which is only close if an end is in hidden text. */
  let shownAt = selectedNodes();

  /** Follows the browser's selection when it moves inside the editor. */
  function readSelection() {
    const nodes = selectedNodes();
    const [anchorNode, anchorOffset, focusNode, focusOffset] = nodes;
    if (composition || !root.contains(anchorNode) || !root.contains(focusNode)) return;
    if (nodes.every((value, i) => value === shownAt[i])) return;
    const last = shownAt;
    shownAt = nodes;
    const read = {
      anchor: view.offsetAt(anchorNode!, anchorOffset),
      head: view.offsetAt(focusNode!, focusOffset),
    };
    selection = outsideQuoteMarkers(read);
    if (isSelectAll()) return select({ anchor: 0, head: current.to });
    if (held) return void reveal();
    if (isBesideTable(focusNode!, focusOffset)) return leaveTableEdge(last);
    if (selection === read) reveal();
    else select(selection);
  }

  /** Quote markers never show, so a selection only starts or ends among them if it is everything. */
  function outsideQuoteMarkers(next: Selection): Selection {
    const { from, to } = rangeOf(next);
    if (from === 0 && to === current.to) return next;
    const anchor = behindQuoteMarkers(next.anchor);
    const head = behindQuoteMarkers(next.head);
    return anchor === next.anchor && head === next.head ? next : { anchor, head };
  }

  /**
   * Passes the quote markers that an offset is in front of or between, up to the text or a list
   * marker. More than one space behind a marker is the writer's, and the cursor can stand in it.
   */
  function behindQuoteMarkers(offset: number): number {
    const { source } = current;
    let hasPassed = false;
    for (const { kind, to } of linePrefix(current, lineStart(source, offset))) {
      if (kind === 'listMarker' && offset <= to) break;
      if (kind === 'quoteMarker' && offset <= to) {
        hasPassed = true;
        offset = /[ \t]/.test(source[to] ?? '') ? to + 1 : to;
      } else if (kind === 'indent' && hasPassed) offset = to;
    }
    return offset;
  }

  /** Goes to the stop that the text has here, or past it if that is where the cursor came from. */
  function leaveTableEdge([, , lastNode, lastOffset]: typeof shownAt) {
    const browser = document.getSelection()!;
    const stop = view.positionAt(selection.head);
    const { isCollapsed } = browser;
    if (stop[0] === lastNode && stop[1] === lastOffset)
      browser.modify(isCollapsed ? 'move' : 'extend', 'backward', 'character');
    const [, , node, offset] = selectedNodes();
    if (isBesideTable(node!, offset)) {
      if (isCollapsed) browser.collapse(...stop);
      else browser.extend(...stop);
    }
    readSelection();
  }

  /** Select All starts on the editor itself, but so can a drag or a key next to a table. */
  let startsOnRoot = false;
  root.addEventListener('selectstart', (event) => {
    startsOnRoot = event.target === root;
  });

  /** Chromium leaves out hidden syntax at both ends, so nothing visible is left outside. */
  function isSelectAll(): boolean {
    const { from, to } = rangeOf(selection);
    const isAll =
      startsOnRoot && from < to && view.isHidden(0, from) && view.isHidden(to, current.to);
    startsOnRoot = false;
    return isAll;
  }

  const revealState = (): RevealState => ({ ranges: [rangeOf(selection)], focused, readOnly });

  /** What was revealed before the first of several clicks. */
  let beforeClicks = revealState();
  /** What the mouse button went down on, until it is released. */
  let held: Node | null = null;

  const reveal = () => view.reveal(held ? beforeClicks : revealState());

  // A marker that appears moves the text after it. So nothing changes while the button is down,
  // and a second or third click finds the text where the first one did.
  root.addEventListener('mousedown', (event) => {
    if (event.button) return;
    if (event.detail === 1) beforeClicks = revealState();
    held = event.target as Node;
    const hasMoved = reveal();
    if (event.shiftKey || event.detail < 2 || (event.detail === 2 && !hasMoved)) return;
    // The browser has already chosen the clicked node, from the text as it was before this moved it.
    event.preventDefault();
    selectAround(event.clientX, event.clientY, event.detail === 2 ? 'word' : 'line');
  });

  function selectAround(x: number, y: number, unit: 'word' | 'line') {
    const point = document.caretPositionFromPoint(x, y);
    if (!point) return;
    const selected = document.getSelection()!;
    selected.collapse(point.offsetNode, point.offset);
    if (unit === 'word') {
      selected.modify('move', 'forward', 'character');
      selected.modify('move', 'backward', 'word');
      selected.modify('extend', 'forward', 'word');
    } else {
      selected.modify('move', 'backward', 'paragraphboundary');
      selected.modify('extend', 'forward', 'paragraphboundary');
    }
  }

  function release() {
    if (!held) return;
    readSelection();
    const clicked = held;
    held = null;
    const [anchorNode, , focusNode, focusOffset] = shownAt;
    if (!root.contains(anchorNode) || !root.contains(focusNode)) return void reveal();
    if (isBesideTable(focusNode!, focusOffset)) {
      leaveTableEdge(shownAt);
      return highlight(selection);
    }
    const isCursor = selection.anchor === selection.head;
    // Between two words, a click stays with the one that the browser chose.
    if (isCursor && !isAtEdge(selection.head, clicked)) return void reveal();
    const anchor = outsideSyntax(selection.anchor, anchorNode!, isCursor ? clicked : focusNode!);
    const head = outsideSyntax(selection.head, focusNode!, isCursor ? clicked : anchorNode!);
    highlight({ anchor, head });
  }

  function highlight({ anchor, head }: Selection) {
    const { from, to } = highlightedRange(current, rangeOf({ anchor, head }));
    [anchor, head] = anchor < head ? [from, to] : [to, from];
    // Selecting it again would move the cursor from the end of a wrapped line to the next one.
    if (anchor === selection.anchor && head === selection.head) reveal();
    else select({ anchor, head });
  }

  /**
   * The mouse cannot reach hidden syntax, so a selection that covers a label would stop in front of
   * its closing marker. This leaves the inline elements around `node` if only hidden syntax is
   * between the offset and their edge, but not the ones that `other` is in too.
   */
  function outsideSyntax(offset: number, node: Node, other: Node): number {
    let element = node.parentElement!;
    while (element.matches(inlineElements) && !element.contains(other)) {
      const { from, to } = rangeIn(element);
      if (view.isHidden(offset, to)) offset = to;
      else if (view.isHidden(from, offset)) offset = from;
      else break;
      element = element.parentElement!;
    }
    return offset;
  }

  /** Whether an offset has text on one side only, in its line or in the cell that was clicked. */
  function isAtEdge(offset: number, clicked: Node): boolean {
    const { from, to } = rangeIn(clicked);
    if (view.isHidden(from, offset) || view.isHidden(offset, to)) return true;
    return lineEdge(offset, false) !== offset;
  }

  const rangeIn = (node: Node): Range => ({
    from: view.offsetAt(node, 0),
    to: view.offsetAt(node, node.childNodes.length),
  });

  const releases = ['pointerup', 'pointercancel', 'contextmenu'];
  for (const type of releases) window.addEventListener(type, release);

  function select(next: Selection) {
    selection = outsideQuoteMarkers(next);
    reveal();
    showSelection(selection);
  }

  function showSelection({ anchor, head }: Selection) {
    document.getSelection()!.setBaseAndExtent(...view.positionAt(anchor), ...view.positionAt(head));
    shownAt = selectedNodes();
  }

  /** Scrolls as little as it takes. The browser only does this for selections that it makes. */
  function scrollToCursor() {
    const focus = document.getSelection()!.focusNode;
    const lineHeight = parseFloat(getComputedStyle(focus?.parentElement ?? root).lineHeight);
    let cursor = cursorRect();
    for (let box: HTMLElement | null = root; (box = box.parentElement); ) {
      // The range measures the glyphs. Keep the leading around them visible too.
      const leading = Math.max(0, Math.ceil((lineHeight - cursor.height) / 2)) || 0;
      const isPage = box === document.documentElement;
      const { top, bottom } = isPage
        ? { top: 0, bottom: innerHeight }
        : box.getBoundingClientRect();
      const above = top - cursor.top + leading;
      const below = cursor.bottom + leading - bottom;
      if (above <= 0 && below <= 0) continue;
      const before = box.scrollTop;
      box.scrollTop = before + (above > 0 ? -Math.ceil(above) : Math.ceil(below));
      if (!isPage && box.scrollTop !== before) cursor = cursorRect();
    }
  }

  function cursorRect(): DOMRect {
    const [, , node, offset] = selectedNodes();
    const range = document.createRange();
    range.setStart(node!, offset);
    let rect = range.getClientRects()[0];
    // Chromium measures nothing between an element and the line ending behind it.
    if (node instanceof Text && !rect && offset < node.length) {
      range.setEnd(node, offset + 1);
      rect = range.getClientRects()[0];
    }
    // An empty line has no text to measure, only the `br` that the cursor stands in front of.
    const line = node!.childNodes[offset] as HTMLElement | undefined;
    return rect ?? (line ?? root).getBoundingClientRect();
  }

  /** Applies an edit as an undo step. `input` lets a run of typing become a single step. */
  function apply(edit: Edit | null, input = '') {
    if (!edit || (edit.from === edit.to && !edit.text)) return;
    history.record(current.source, edit, selection, input);
    change(edit);
  }

  function change({ from, to, text, selection: next }: Edit) {
    const { source } = current;
    current = parse(source.slice(0, from) + text + source.slice(to), inlineCache);
    view.render(current);
    select(next);
    scrollToCursor();
    options.onChange(current);
  }

  function travel(edit: Edit | null) {
    if (edit) change(edit);
  }

  /** Puts the selected source on a clipboard, and returns the range it took. */
  function copyTo(data: DataTransfer): Range | null {
    endComposition();
    readSelection();
    if (selection.anchor === selection.head) return null;
    const range = copiedRange(current, rangeOf(selection));
    data.clearData();
    data.setData('text/plain', current.source.slice(range.from, range.to));
    return range;
  }

  /** Handles the keys in `jumps`, and returns whether this was one. */
  function jump({ key, ctrlKey, metaKey, shiftKey }: KeyboardEvent): boolean {
    const target = jumps[(ctrlKey ? 'Control+' : '') + (metaKey ? 'Meta+' : '') + key];
    if (!target || readOnly) return false;
    if (target === 'start') moveTo(0, shiftKey);
    else if (target === 'end') moveTo(current.to, shiftKey);
    else moveToLineEdge(target, shiftKey);
    scrollToCursor();
    return true;
  }

  const moveTo = (head: number, extend: boolean) =>
    select({ anchor: extend ? selection.anchor : head, head });

  function moveToLineEdge(direction: string, extend: boolean) {
    const before = selection.head;
    document.getSelection()!.modify(extend ? 'extend' : 'move', direction, 'lineboundary');
    const [, , node, offset] = selectedNodes();
    const reached = view.offsetAt(node!, offset);
    const head = lineEdge(reached, reached === before && /backward|left/.test(direction));
    // Selecting it again would move the cursor from the end of a wrapped line to the next one.
    if (head === reached) readSelection();
    else moveTo(head, extend);
  }

  /**
   * The edge of a line's text, if only hidden syntax separates it from an offset. Repeating the key
   * at the start of the text goes on to the list marker in front of it.
   */
  function lineEdge(offset: number, isRepeated: boolean): number {
    const { source } = current;
    const start = lineStart(source, offset);
    const prefix = linePrefix(current, start);
    const textStart = prefix.at(-1)?.to ?? start;
    if (isRepeated && offset <= textStart) {
      const marker = prefix.findLast(({ kind, from }) => kind === 'listMarker' && from < offset);
      return marker?.from ?? offset;
    }
    // Text typed after the backslash of a hard break would undo the break.
    const end = offset + source.slice(offset).search(/\\?[\r\n]|$/);
    if (offset < end && view.isHidden(offset, end)) return end;
    return textStart < offset && view.isHidden(textStart, offset) ? textStart : offset;
  }

  root.addEventListener('keydown', (event) => {
    // The key belongs to the input method. The host must not send the draft on its Enter.
    if (event.isComposing) return event.stopPropagation();
    // Quick keys arrive before the browser reports the cursor move of the last one.
    readSelection();
    if (event.altKey) return;
    if (jump(event)) return event.preventDefault();
    if (!hasCommandKey(event)) return;
    const key = event.key.toLowerCase();
    const isRedo = key === 'z' ? event.shiftKey : key === 'y' && event.ctrlKey;
    const command = event.shiftKey ? undefined : keyCommands[key];
    if (key !== 'z' && !isRedo && !command) return;
    event.preventDefault();
    if (readOnly) return;
    if (command) apply(command(current, selection));
    else travel(isRedo ? history.redo() : history.undo());
  });

  // Every change goes through the source. What cannot be cancelled ends in `compositionend` for an
  // input method, and in `input` for anything else.
  root.addEventListener('beforeinput', (event) => {
    if (!event.cancelable) return;
    event.preventDefault();
    if (readOnly) return;
    endComposition();
    readSelection();
    if (event.inputType === 'historyUndo') travel(history.undo());
    else if (event.inputType === 'historyRedo') travel(history.redo());
    else apply(editFor(event), event.inputType);
  });

  // Chromium sends only `input` for `execCommand` and for Electron's `webContents.replace`.
  root.addEventListener('input', () => {
    if (!composition) adoptPage();
  });

  /**
   * Makes an edit of what the browser did to the page, and builds the page again from the source.
   * Line breaks that the browser adds are elements, not text, so they do not get into the draft.
   */
  function adoptPage() {
    const { source } = current;
    const text = root.textContent!;
    const behindCursor = document.createRange();
    behindCursor.selectNodeContents(root);
    const [, , node, offset] = selectedNodes();
    if (root.contains(node)) behindCursor.setStart(node!, offset);
    const trailing = behindCursor.toString().length;

    const shared = Math.min(source.length, text.length);
    let from = 0;
    while (from < shared && source[from] === text[from]) from++;
    let end = 0;
    while (end < shared - from && source.at(-1 - end) === text.at(-1 - end)) end++;
    const inserted = text.slice(from, text.length - end);
    const to = source.length - end;
    // Chromium also deletes a hidden list or quote marker in front of a line that it replaces.
    while (from < to && view.isHidden(from, from + 1)) from++;
    const length = from + inserted.length + source.length - to;

    root.replaceChildren();
    view = new View(root);
    view.render(current);
    select(selection);
    const cursor = cursorAt(Math.max(0, length - trailing));
    apply({ from, to, text: inserted, selection: cursor });
  }

  /** Where the cursor stands right after a typed quote mark, which already added its space. */
  let behindQuoteMark: Selection | null = null;

  function editFor(event: InputEvent): Edit | null {
    const { inputType } = event;
    const selected = rangeOf(selection);
    const isCursor = selected.from === selected.to;
    const isDeletion = inputType.startsWith('delete');
    if (isDeletion && !isCursor) return replacement(selected, '');
    if (inputType === 'insertText' && event.data === ' ' && selection === behindQuoteMark) {
      behindQuoteMark = null;
      return null;
    }
    if (inputType === 'insertText' && event.data === '>') {
      const edit = quoteMark(current, selection);
      behindQuoteMark = edit && edit.selection;
      if (edit) return edit;
    }
    const edit = inputCommands[inputType]?.(current, selection);
    if (edit) return edit;
    if (isDeletion)
      return replacement(deletedRange(current, selected.from, inputType, targetOf(event)), '');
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

  root.addEventListener('compositionstart', () => {
    readSelection();
    composition = rangeOf(selection);
    const { from, to } = composition;
    if (from === to) return;
    // Chromium would merge the selected blocks and lose the syntax that is hidden in them.
    const { source } = current;
    view.render(parse(source.slice(0, from) + source.slice(to)));
    view.reveal({ ranges: [{ from, to: from }], focused, readOnly });
    showSelection(cursorAt(from));
  });

  root.addEventListener('compositionend', ({ data }) => {
    if (!composition) return;
    const replaced = composition;
    composition = null;
    // Chromium has changed this block, and removes its hidden syntax when a line becomes empty.
    view.forget(replaced.from);
    if (data) return apply(replacement(replaced, data));
    view.render(current);
    select(selection);
  });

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
    if (readOnly) return;
    endComposition();
    readSelection();
    receive(event.clipboardData!, rangeOf(selection));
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
    endComposition();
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
    const { focusNode, focusOffset, isCollapsed } = document.getSelection()!;
    // Chromium puts the cursor at the start if the selection was in another field.
    const isReset =
      isCollapsed &&
      root.contains(focusNode) &&
      view.isHidden(0, view.offsetAt(focusNode!, focusOffset));
    if (!isReset || held) return void reveal();
    select(selection);
    scrollToCursor();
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
      endComposition();
      root.focus();
      select(cursorAt(current.to));
      scrollToCursor();
    },
    setReadOnly(value) {
      if (value === readOnly) return;
      endComposition();
      readOnly = value;
      applyReadOnly();
      reveal();
    },
    setSpellcheck(spellcheck) {
      root.spellcheck = spellcheck;
    },
    replaceDocument(source) {
      if (source === current.source) return;
      endComposition(false);
      history = new History();
      current = parse(source, inlineCache);
      view.render(current);
      const clamp = (offset: number) => Math.min(offset, source.length);
      const kept = { anchor: clamp(selection.anchor), head: clamp(selection.head) };
      if (focused) select(kept);
      else selection = kept;
    },
    destroy() {
      document.removeEventListener('selectionchange', readSelection);
      for (const type of releases) window.removeEventListener(type, release);
      root.remove();
    },
  };
}
