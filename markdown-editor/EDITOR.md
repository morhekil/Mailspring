# Editor

```ts
import { mount } from './editor.ts';
import { renderEmail } from './email.ts';

const editor = mount(element, {
  source: 'Hello **Ana**',
  label: 'Message body',
  spellcheck: true,
  readOnly: false,
  onChange: (document) => save(document.source),
  onFiles: (files) => attach(files),
});
renderEmail(editor.getDocument());
```

`mount` adds an editable element to `element`. The page also needs [editor.css](editor.css). This file
is for people who embed the editor or change it. [README.md](README.md#keys) describes the keys and
the clipboard for writers.

## What a host can rely on

- **Changes.** `onChange` runs once per edit, undo or redo, before the key event returns. A shortcut
  such as Cmd+Enter therefore finds the last character in `getDocument()`.
- **Keys.** Keydown events bubble to the host. `defaultPrevented` is set for formatting, links,
  indenting, undo and redo, and for keys that go to either end of a line or of the draft. It is not
  set for Cmd/Ctrl+A, C, X and V, because the browser handles these after the keydown event. A locked
  draft leaves the keys that move the cursor to the browser too.
- **Enter while composing.** While an input method composes text, keydown events stop at the editor,
  so that the Enter that accepts a word does not send the message.
- **Files.** `onFiles` runs once for each paste or drop of files, and the editor inserts nothing. Text
  that comes with a picture of itself, such as copied spreadsheet cells, is inserted instead. A locked
  editor ignores both.
- **Focus.** `focus()` returns to the last selection. `focusEnd()` goes to the end of the draft and
  scrolls there.
- **Another copy of the draft.** `replaceDocument` does not call `onChange`. It clears the undo
  history and drops what an input method is composing. The cursor stays at its offset, or goes to the
  end of a shorter draft. If the source is the same, nothing happens, so a host can send back what
  `onChange` gave it.
- **Locking.** `setReadOnly(true)` keeps the focus, and writers can still select and copy the text. The
  editor keeps text that an input method is composing, so `onChange` can run before `setReadOnly`
  returns.
- **Removal.** `destroy()` removes the element and its listeners, and drops what an input method is
  composing. Calling it twice is safe.

## How an edit works

Every character of the source is in a text node of the editable element, in order, so its
`textContent` is the source. Hidden Markdown is there with `display: none`. That makes a position on
the page a position in the source, and nothing that the writer typed can go missing.

Chromium exposes each ordered-list number in the accessibility tree through the same generated
marker that draws it. When the caret reveals the Markdown marker, Chromium exposes the written
marker and drops the generated number. Unordered bullet glyphs stay hidden from assistive technology.

1. The editor cancels the browser's own edit when `beforeinput` is cancelable.
2. A command turns the key into an `Edit`: a range of the source, its new text and the selection.
3. `parse` reads the new source and `layout.ts` describes the elements to show for it. The editor
   reuses relative inline nodes for unchanged block text and assigns fresh source offsets. Text
   with square-bracket syntax is parsed against the current draft's reference definitions.
4. `view.ts` changes the DOM nodes that differ. The others stay, with their spelling marks.
5. The editor sets the selection, scrolls to the cursor and calls `onChange`. It reuses the caret's
   rectangle across ancestors until a scroll moves it.

Moving the cursor only adds or removes the class `md-on`, which shows the Markdown around it. Quote
markers never show, because the borders stand for them. So `outsideQuoteMarkers` keeps the cursor and the
ends of a selection behind them, except when the whole draft is selected.

During input method composition, Chromium writes provisional text to the page. The editor saves the
source selection at `compositionstart` and ignores provisional `input` events. At `compositionend`,
it rebuilds the affected block and applies the committed text once at the saved range. If composition
ends without committed text, it restores the source view and selection. Commands that change the
draft during composition first call `endComposition`.

Outside composition, `adoptPage` handles native edits that reach `input` without a cancelable
`beforeinput`, such as a spelling replacement. It compares the page's text with the Markdown source
to find the changed range, preserves hidden syntax at the beginning of that range, and rebuilds the
DOM from the source. A text change enters the editor's undo history with the cursor taken from the
native edit. Browser-added markup alone leaves the source and its history unchanged.

An edit runs `layout.ts` only for the blocks that it changes, and a cursor move looks only at the
blocks that it touches. `tests/performance.spec.ts` measures both in a 150 KB draft.

## Blank lines

Every blank line is an ordinary line, in the editor and in the email, and no block has a margin. So each
blank line adds the same height, and the cursor stands on it like on any other line. A rule is the
exception: it keeps the browser's own margin.

A code block without its closing fence also shows the empty line that it ends in. If it has no text, it
is taller than in the email, because its fence always shows.

Arrow Up enters a closed code block from below on its last visible line, even if that line is empty.
Arrow Up and Arrow Down also leave a list item in one press when the cursor is on its revealed marker.

## Chromium behaviour that the code works around

| What Chromium does | Where the editor deals with it |
|---|---|
| Cannot show a cursor in hidden text, and moves it to the nearest visible place | `selection` keeps the source offsets until the browser's selection moves away from `shownAt` |
| Ends a word or line deletion at visible text, which can be behind hidden Markdown or on another line | `deletion.ts` |
| Leaves out hidden Markdown at both ends of Select All, of a triple-click and of a drag, and on a click behind a line | `isSelectAll`, `outsideSyntax`, `highlight` |
| Chooses the clicked node before the page hears of the click | Nothing shows or hides while the button is down. `selectAround` repeats a double or triple click after the text has moved |
| Has an extra place for the cursor on each side of a table | `leaveTableEdge` |
| Scrolls on Home and End on a Mac, and does not move the cursor | `jumps` |
| Treats an absolutely positioned list marker as a separate line | The revealed marker hangs in the gutter from a zero-width box on the item's first line |
| Skips trailing newlines when entering a code block from below | A `br` draws the break before the closing fence. The source newline stays hidden beside it |
| Moves the cursor to the next line when the end of a wrapped line is selected again | The editor does not set a selection that is already there |
| Does not scroll to a selection that a script makes | `scrollToCursor` |
| Measures nothing for a cursor between an element and the line ending behind it | `cursorRect` |
| Puts the cursor at the start when the focus comes from another field | The `focus` listener |
| Can put the cursor in front of hidden Markdown at the start of a line | `outsideQuoteMarkers` moves it behind quote markers |
| Reports a cursor move only after the next key, if that one is quick | `keydown` reads the selection first |
| Changes a block's nodes while it composes, and deletes hidden Markdown next to a line that becomes empty | `view.forget` builds the block again |
| Changes the DOM outside composition without a cancelable `beforeinput` | `adoptPage` reconciles the changed text on `input` |
| Never reports the end of a composition whose text a script has replaced | `endComposition` |
| Lays out all blocks of a box again when one of them changes | `view.ts` puts about 100 blocks in a box of their own, a `Group` |

## Tests

`tests/editor-*.spec.ts` run in Chromium. In their helpers, `|` marks the cursor and `^` the other end
of a selection: `select(page, 'a **^bold|** b')` selects a word, and `marked(page)` returns the source
with the same marks. `paintedCaret(page)` looks for the caret in a screenshot, because Chromium can
have a cursor without painting one. Next to hidden Markdown, `marked(page)` does not tell where the
next character goes, so type one and compare the source.

The tests compose text through the DevTools protocol. Opening another tab in the same window ends
such a composition early, in any text field, so give each test its own browser context, as Playwright
does by default. Check a real input method, the spelling menu and VoiceOver by hand: the tests do not
reach them.

## Files

| File | Responsibility |
|---|---|
| `editor.ts` | `mount`: events, selection, focus and input methods |
| `commands.ts` | What Enter, Backspace, Delete and the shortcut keys change |
| `deletion.ts` | What the keys that delete a character, a word or a line remove |
| `clipboard.ts` | What a copy takes along, what a drag highlights, and what a paste or drop brings |
| `history.ts` | Undo and redo steps |
| `edits.ts` | The types of selections, edits and commands |
| `layout.ts` | The elements and classes for a document |
| `view.ts` | The DOM of a layout, and positions in it for source offsets |
| `reveal.ts` | When Markdown shows |
| `editor.css` | Type, spacing and colours, and how Markdown is hidden |
