# Standalone Markdown editor and Mailspring integration

Build a custom inline editor and lossless Markdown parser. Writers edit one pane and see formatting
in place. Moving into a phrase reveals its Markdown. The original text remains the document.

**Integration starts only after both reviews pass.** First I test and refine the standalone build.
Then you try that same build and approve it. Until then, Mailspring keeps its current composer,
renderer, preview, settings, draft storage and send behaviour.

## Stage 1 – Build the standalone editor

Keep the implementation in a self-contained directory outside `app/`. Use TypeScript, browser APIs
and existing development tools. Add no runtime dependencies. The editor must run without Electron,
React, an account, a database or a Mailspring build. Use red, green and refactor cycles for each slice.

### Module boundaries

| Module | Public contract | Responsibility |
|---|---|---|
| Parser | `parse(source) → document` | Retain the source and describe blocks, inline elements, delimiters and literal text by range. |
| Email renderer | `renderEmail(document) → html` | Produce the authored HTML fragment, including email styles and validated links. |
| Browser editor | `mount(element, options) → editor` | Own input, selection, history, editable DOM and marker visibility. |
| Playground | Public editor and renderer APIs | Host the standalone UI and simulate the events a composer supplies. |
| Mailspring adapter, Stage 3 only | Same public APIs | Connect the editor to the draft session, files, commands, theme and generated content. |

The parser and email renderer run in Node without a DOM. Both renderers consume the same tree.
The editor never reads email HTML back into Markdown. Neither host reads editor DOM to obtain source.
Keep tree and host contracts covered by fixtures so changes to one module can be tested independently.

Mount with an initial source, accessible label, spellcheck and read-only flags, an `onChange(document)`
callback and a file handler. Report each committed source change synchronously, including undo and redo.
The host can read the current document, focus the editor or its end, update flags, replace the document
and destroy the instance. Destruction releases listeners and pending work.

An identical source update is a no-op. An authoritative replacement clamps selection, clears stale
history and emits no edit. The host decides when a replacement is authoritative. Test two instances,
unmounting and remounting through this API before writing the Mailspring adapter.

### Build order

1. **Prove lossless editing with one paragraph, bold text and a link.** Use half-open UTF-16 offsets
   throughout. Leaf ranges must cover every input character exactly once, including whitespace and
   unfinished syntax. Parsing never normalises text. Normalise clipboard line endings at insertion.
2. **Exercise the hardest input paths early.** Map DOM selection endpoints to source offsets and back,
   preserving direction. Apply edits as source range replacements. Start with native `contenteditable`
   and `beforeinput`. Reconcile non-cancellable changes such as spellcheck. Keep the composing DOM
   intact during IME input and commit once. Verify undo, deletion, range selection and wrapping
   around revealed links before extending the grammar.
3. **Complete the syntax and email output.** Parse blocks then inline content. Support the elements
   below, including references defined later. Render incomplete or unsupported syntax literally.
   Build editable nodes with DOM APIs. Escape email text and attributes, allow only HTTP(S) and
   mailto destinations and keep editor links inert. Test tables through the same rules.
4. **Finish the playground and document how to run it.** Provide one local start command and a
   local URL. Open on a usable writing surface. Offer a blank draft, representative samples and
   reset. Let the tester inspect exact source and rendered email separately without changing the
   selection. Include narrow and wide layouts, light and dark themes, read-only mode, spellcheck
   and simulated host replacement. Show received files locally. Never send mail or upload input.

Start with full-document parsing on edits. Reuse the parsed document for HTML. Changing selection
only updates presentation. Measure before introducing incremental parsing or virtualisation.

**Ready for evaluation** when the playground runs independently, the unit and browser suites pass,
and a tester can reproduce each behaviour below using the public UI.

## Stage 2 – Evaluate, refine and hand over

### My evaluation

1. Run the full standalone matrix below in Chromium. Use the UI myself in a visible browser.
   Write a fresh email, revise a long reply, paste a formatted document and edit it down to an
   empty draft. Inspect the rendered result alongside the exact source after each sequence.
2. Watch the caret and scroll position while dragging backwards across blocks, revealing a long
   URL near a wrap, entering a collapsed table and crossing blank lines. Check real keyboard,
   mouse, clipboard, composition, focus, accessibility and theme behaviour. Inspect screenshots
   at narrow and wide widths. Record any platform checks that require a different environment.
3. Compare output with independently specified fixtures and the current Mailspring renderer on
   a frozen corpus. Record intentional differences. Check latency on the same build and machine.
4. For every defect, reproduce it, identify the missing unit and browser coverage, add a failing
   test, fix it and rerun the affected checks. Repeat the whole suite and hands-on flows on the
   final candidate. Do not hand over a build with known editing defects or unexplained differences.

### Your review

I will share the running local URL, restart command, build identifier, short test results, sample
drafts and any unverified platform checks. Leave the playground available for free-form use.
You can try your own writing and decide whether the editor feels right. Turn feedback into regression
cases, repeat my evaluation and give you the revised build.

**Stop here until you explicitly approve the evaluated build for integration.** A green suite or a
handoff alone cannot start Stage 3. Record the approved version and the decisions below.

**Approval record (2026-12-22).** The user approved Stages 1 and 2. The approved build is `9320e3cd6`.
D1 is adopted. D2 is delivered (see Stage 3 status). For existing
drafts, untouched ones keep their saved HTML, including on send. The first text edit renders the whole
message again, and undoing to the opened text in the same session restores the earlier HTML with the
current signature and quote.

| Decision | Proposed behaviour to try |
|---|---|
| D1 – Single newline | Render a soft break as `<br>`. Try hard-wrapped pasted text too. The current renderer joins those lines visually. |
| D2 – Preview | Use a single editing pane. Retire Mailspring's split preview only after integrated viewer checks pass. The playground keeps its inspection tools. |
| Existing drafts | Preserve saved HTML on untouched drafts. Test the first edit under the new renderer and agree how to handle visible differences before integration. |

## Stage 3 – Embed the approved build in Mailspring

**Status (2026-12-22): delivered, uncommitted.** The composer mounts the shared editor. The viewer
parity check passed in development and packaged Electron, after which the split preview and
`core.composing.markdownPreview` were removed. A profile with the old setting still opens.

The final packaged run passed five checks: the old preview setting, format switching with source
fidelity, viewer parity, an unsigned draft with focus at the end, and a full typed line above a long
quote. Jasmine (4510), the standalone Node suite (462), the Chromium scroll suite (5), lint and type
checks passed. The package was built in an isolated source copy with the packaged sync binary, and
its editor resource was regenerated after the last scroll fix.

**Performance (2026-12-23), hidden dev app on an Apple M1 Max.** Typing in the composer had two costs that
the standalone editor does not. React walked the whole draft on each commit to save its selection
(about 17 ms per key), and `ScrollRegion` restyled the whole draft whenever a scroll started or stopped
(about 47 ms). Both are fixed in the composer, uncommitted.

| Test | Result |
|---|---|
| T1.3 | No slower than `9320e3cd6`: samples average 356 ms, against 355 ms. The median of 10 swings between about 130 and 390 ms in every build, because about half of the windows open in 130 ms and half in 600 ms. |
| T10.1 | Passed in every run. p95 to the next frame is 9 to 13 ms. |
| T10.3, standalone | Intermittent: 8 of 10 runs passed, and 9 of 10 for `9320e3cd6`. In the traced slow tasks the main thread waited for up to 850 ms and used 11 to 15 ms of CPU. What it waited for is not known. |
| T10.4, standalone | 5 of 5 runs passed. The highest p95 was 43 ms. |
| T10.4, composer | **8 of 10 passed** with group containment. Start p95 was 34.8 to 61.8 ms, middle 33.4 to 42.3 ms and end 29.5 to 35.3 ms. Only the start missed, at 50.0 and 61.8 ms. The longest task was 61 ms. |

Changing the first heading to a paragraph shifts the groups below it. Layout and style containment
reduced Chromium's prepaint CPU time for that key from 10.9 to 1.8 ms in separate traces. Earlier
runs passed 5 of 10 times with the two composer fixes and 0 of 6 without them. The machine was
less busy in the [group-containment runs](../docs/fork/markdown-compose-performance.md#t104-after-group-containment),
so the change in pass rate cannot be attributed to containment alone.

On `5ff1556f5`, headless Chromium passed T10.3 in ten serial runs. The longest reported task was
83 ms. The hidden dev composer passed T10.4 in seven of ten serial runs. The three misses occurred
at the start of the draft, at 50.0, 50.6 and 51.0 ms p95. The longest reported task was 55 ms. The
[run log and diagnostic trace summary](../docs/fork/markdown-compose-performance.md#rerun-on-5ff1556f5)
record the environment and each result.

On `14f100659`, T10.4 passed 10 of 10. T10.3 passed 7 of 10. Traces on the baseline and final
revision identified Chromium waiting for compositor commit completion during scroll.
[Final performance record](../docs/fork/markdown-compose-performance.md#final-run-on-14f100659).
Packaged timings, manual platform checks and external sends remain in M3.

1. Establish the current packaged baseline with an isolated synthetic profile. Keep the standalone
   playground and suite runnable. Import the approved modules directly without copying or forking them.
2. In `composer-editor-markdown.tsx`, mount and dispose the editor through its API. Preserve the
   component's focus and file contracts. In `composer-view.tsx`, route commands, empty-body clicks,
   send locking and attachment handling. Keep application shortcuts available across keymap templates.
3. In `markdown-body.ts`, wrap the new renderer's authored fragment exactly once and preserve
   `splitMarkdownBody` and the generated suffix. Keep signatures and quoted mail in a separate
   sandboxed frame below the editor. Preserve the CSP, disabled scripts and blocked navigation.
   Reuse unchanged quote DOM while typing. Size the frame to its content up to 24em, then scroll.
4. Preserve local-only Markdown sidecars, checksum fallback to the ordinary editor, pop-out handoff
   and unsaved edit protection. Exercise the agreed old-draft policy on open, close, first edit,
   undo and send. Check the actual outgoing body including generated content. Leave Slate and
   plain text behaviour unchanged.
5. Verify the real viewer, development app and packaged app. Apply D2 only after parity passes,
   updating `composer.less`, the toggle and `core.composing.markdownPreview` together. Check old
   profiles. Update `docs/fork/markdown-compose.md` and the README fork list with the delivered behaviour.

Keep fixes in the module that owns the behaviour. Reproduce core defects in the playground and
host-specific defects in Electron. Run both suites after integration changes.

## Editing behaviour

### Elements and reveal rules

"Touches" means the editor has focus and a selection range overlaps the element's range, edges
included: `range.from <= element.to && range.to >= element.from`. When the editor has no focus, or
the draft is locked for sending, nothing is revealed. A revealed marker is shown in a dimmed colour.
Nested elements reveal independently: a cursor inside italic text inside bold text reveals both.

| Element | Shown when not touched | Revealed when |
|---|---|---|
| Bold `**a**`, `__a__` | Bold text, markers hidden | Selection touches the element |
| Italic `*a*`, `_a_` | Italic text, markers hidden | Same |
| Strikethrough `~~a~~` | Struck text, markers hidden | Same |
| Inline code `` `a` `` | Monospace, backticks hidden | Same |
| Link `[label](url)` | Label in link colour, underlined. `[`, `](url)` hidden | Same. Full source shown |
| Autolink `<https://…>` | URL in link colour, angle brackets hidden | Same |
| Reference link `[label][ref]` | Label as a link, `[ref]` hidden | Same |
| Link definition `[ref]: url` | Whole line dimmed (it is not sent) | Always shown |
| Heading `# a` to `###### a` | Heading size and weight, `#`s and the space hidden | Selection touches the heading line |
| Setext heading (`a` over `===` or `---`) | Heading style, underline hidden | Selection touches the heading |
| Bullet marker `-`, `*`, `+` | Drawn as a bullet of the list's nesting level | The cursor (empty selection) is in or at an edge of the marker |
| Ordered marker `3.`, `3)` | Drawn as the number the mail will show | Same as bullet |
| Blockquote `>` | Hidden. The line gets the quote border and padding | The cursor is in or at an edge of that line's marker |
| Backslash escape `\*` | Backslash hidden | Selection touches the escape |
| Hard break (trailing `\` or two spaces) | Backslash hidden. Spaces unchanged | Selection touches it |
| Fenced code | Monospace block, fences hidden | Selection touches the block |
| Indented code | Monospace block | Nothing to reveal |
| Horizontal rule `---` | Horizontal rule | Selection touches the rule |
| Table | Rendered table | Selection touches the table |
| HTML entity `&amp;` | Source as typed | Known difference: the mail shows `&` |

List and quote markers follow the cursor only, not range selections, so selecting a paragraph leaves
its bullet drawn, as Lettera does.

The ordered number drawn is the one the mail will show: the first item's own number, then counting
up, whatever the later items say in the source.

Clicking a link places the cursor. It never navigates.

### Selection and clipboard

- Copy Markdown as `text/plain`. If a selection covers a whole inline label, include its delimiters
  and destination in the clipboard range only. Cut removes the copied range. Typing, deleting
  or pasting over the label edits only the selected text. Preserve partial selections exactly.
- Cross hidden markers in one arrow step. Revealed characters are ordinary editable text.
- Paste plain text with LF line endings. Preserve tabs, trailing spaces and blank lines.
  Route file paste and drop to the host exactly once, without inserting filenames.
- Undo and redo restore source and selection locally. Leave host send commands unclaimed.
- **Tab.** Tab and Shift+Tab move focus out of the editor, as they do for the textarea today. List
  items indent with Cmd/Ctrl+] and outdent with Cmd/Ctrl+[.
- **Lists.** Enter in a list item starts the next item. Enter on an empty item ends the list.
- **Formatting keys.** Cmd/Ctrl+B and Cmd/Ctrl+I wrap the selection in `**` or `*`, or remove the
  markers if the selection is exactly a bold or italic element. Cmd/Ctrl+K wraps the selection as
  `[selection](` `)` and puts the cursor between the parentheses.
- **Read only.** While the draft is locked for sending the editor is not editable and reveals
  nothing.
- **Direction.** Each line takes its direction from its content. Quote border and list indentation
  use logical properties. The sent blockquote uses a physical `border-left`. That mismatch in
  right-to-left text is a known difference.
- **Accessibility.** The editable element has `role="textbox"`, `aria-multiline="true"` and the
  label "Message body". Drawn bullets and numbers are `aria-hidden`.

### Layout and compatibility

Use native paragraphs, lists, quotes, code blocks and tables. Match the viewer's typography
(`14.5px`, line height `1.5`) and inline email block styles. Wrap long text without horizontal
scrolling. Collapse surplus blank lines until touched. Keep every hidden line reachable by keyboard.
Use the composer's horizontal padding when embedded. Dimmed markers need at least 3:1 contrast.

The supported dialect is defined by the examples below. Raw HTML and image syntax stay literal.
Exclude task checkboxes, footnotes, bare URL linking, rich clipboard conversion and a formatting
toolbar. Document differences from existing mail, including absolute image URLs that currently
render as an exclamation mark followed by a link. Preserve the source even when rendering differs.

## Acceptance tests

| Level | Run |
|---|---|
| U | Standalone unit tests in Node during Stage 1 and on every subsequent change. |
| B | Playwright against the standalone UI in Stages 1 and 2. Repeat shared flows in Electron in Stage 3. |
| M | Hands-on browser checks during Stage 2. Repeat relevant checks in the packaged app. |
| E | Stage 3 only, using an isolated Mailspring profile in development and packaged builds. |
| M3 | Stage 3 only, with separate permission before sending any external email. |

In browser tests read the source through the host API. In Electron also verify `session.markdownSource`.
Use synthetic data. Record the environment, measurements and any skipped checks for each candidate.

### Standalone contracts

- **U** Reconstruct exact input from leaf ranges for empty, partial and complete examples, including
  emoji, combining marks, CRLF, escaped delimiters and repeated whitespace. Check each prefix and
  each deletion of short fixtures. No gaps, overlaps or out-of-bounds ranges.
- **B** Mount two independent editors. Echo a change, replace one document, undo, then destroy
  and remount. Check callback counts, focus, selection, isolation and absence of stale edits.
- **B** Simulate file plus text paste, drop, read-only state and a host shortcut during composition.
  Verify one file callback per event, no filename insertion and no premature send.
- **B** Compare the playground's source and HTML inspectors with the public API. Reset and load
  samples without leaking history between drafts.
- **B** Commit and cancel IME input at a marker boundary. Apply a spelling correction, undo it,
  then type again. Check both the exact source and caret position.
- **B** Test a backwards selection across a list and a link. Replace a complete label by typing,
  pasting and deleting. Preserve its destination and restore the selection on undo.

### T1. Loading and packaging

| ID | Level | Test |
|---|---|---|
| T1.1 | E | A new Markdown draft uses the embedded editor. With D2, the old textarea and preview toggle are absent. |
| T1.2 | E | The same holds in the packaged app (the existing packaged-app test run). |
| T1.3 | E | Opening a composer with the editor takes no more than 50 ms longer than on master, median of 10 runs. |
| T1.4 | U | The parser and email renderer import without `window`, `document` or `AppEnv` defined. |

### T2. Supported syntax

Assert expected node kinds, source ranges and email output independently for each sample.
Check the corresponding editor presentation in the browser.

| ID | Level | Test |
|---|---|---|
| T2.1 | U | Bold, italic, bold-in-italic, italic-in-bold, with `*` and `_`, including intraword `a_b_c` and `a*b*c`. |
| T2.2 | U | Strikethrough with `~~`. A single `~` is literal on both sides. |
| T2.3 | U | Inline code, including backticks inside double-backtick code and unclosed backticks. |
| T2.4 | U | Links with `http`, `https` and `mailto` destinations are links on both sides. |
| T2.5 | U | Links with `javascript:`, `file:`, `data:` and relative destinations are literal text on both sides, with no characters hidden. |
| T2.6 | U | Images `![a](b)` and `![a](https://example.org)` are literal text on both sides. |
| T2.7 | U | Raw HTML, block and inline, is literal text on both sides. |
| T2.8 | U | Bare URLs and `www.` addresses are not links on either side. |
| T2.9 | U | `- [ ] task` is a plain list item on both sides. |
| T2.10 | U | ATX headings levels 1 to 6. `#hashtag` and seven `#`s are paragraphs on both sides. |
| T2.11 | U | Setext headings, including `text⏎--`, agree on both sides. |
| T2.12 | U | Bullet lists with each marker, ordered lists with `.` and `)`, nested lists, and a list directly after a paragraph. |
| T2.13 | U | Blockquotes, nested quotes, lazy continuation lines, a list inside a quote. |
| T2.14 | U | Fenced code with backticks and tildes, with an info string, unclosed. Indented code. |
| T2.15 | U | Tables with alignment rows, and near-tables that are paragraphs. |
| T2.16 | U | Backslash escapes of every escapable character. |
| T2.17 | U | Reference links with a definition, and without one (literal). |
| T2.18 | U | With D1, `one⏎two` yields two lines in the HTML (`<br>`) and two editor lines in one paragraph. |

### T3. Marker reveal

Test reveal decisions with source ranges, focus and selection, then verify the resulting DOM.

| ID | Level | Test |
|---|---|---|
| T3.1 | U | Cursor outside `**bold**`: both markers hidden, text bold. |
| T3.2 | U | Cursor inside the bold text: both markers shown and dimmed. No other element on the line is revealed. |
| T3.3 | U | Cursor immediately before the opening marker or after the closing marker: revealed. One character further away: hidden. |
| T3.4 | U | Two bold elements on one line: only the one with the cursor is revealed. |
| T3.5 | U | Cursor in italic inside bold: both revealed. Cursor in the bold part outside the italic: only bold revealed. |
| T3.6 | U | A range selection across three elements reveals all three and no fourth. |
| T3.7 | U | Test multiple collapsed ranges in the reveal calculation. Each touched element is revealed. |
| T3.8 | U | `focused = false`: nothing is revealed, whatever the selection. |
| T3.9 | U | T3.1 to T3.3 repeated for italic, strikethrough and inline code. |
| T3.10 | U | Link not touched: only the label is visible. Touched: the whole `[label](url)` is visible, markers and URL dimmed. |
| T3.11 | U | Autolink and reference link follow the table in Design. A link definition line is always visible and dimmed. |
| T3.12 | U | Heading: cursor on another line hides `## ` and applies the level class. Cursor anywhere on the heading line shows it. |
| T3.13 | U | Bullet: drawn as a bullet when the cursor is in the item's text. Raw when the cursor is in or at an edge of the marker. Drawn when a range selection covers the whole item. |
| T3.14 | U | Ordered list `1. 1. 1.` draws 1, 2, 3. A list starting `5.` draws 5, 6, 7. Nested lists number separately. |
| T3.15 | U | Blockquote: marker hidden and the line classed as quote. Raw when the cursor is in or at an edge of the marker. Nested quotes get the nested class. |
| T3.16 | U | Escape `\*`: backslash hidden until touched. The `*` is never treated as emphasis. |
| T3.17 | U | Unclosed `**text` hides nothing and styles nothing. |
| T3.18 | U | Read-only state reveals nothing. |
| T3.19 | B | Clicking into bold text shows its markers. Clicking elsewhere hides them. Clicking outside the editor hides all markers. |
| T3.20 | B | Typing `**bold**` character by character: the text turns bold when the closing marker is completed, and the markers hide when the cursor moves away. |
| T3.21 | B | Arrow keys cross a hidden marker in one press, and the document is unchanged afterwards. |

### T4. Source fidelity

| ID | Level | Test |
|---|---|---|
| T4.1 | B | Pasting then editing a document with tabs, trailing spaces, three consecutive blank lines and a trailing newline leaves a source that is byte-identical to what was typed. |
| T4.2 | E | Opening and closing a draft without editing does not change the source or the sidecar file. |
| T4.3 | B | Moving the cursor and selecting through every element of the T10.2 document, without typing, leaves the source unchanged. |
| T4.4 | E | The sent body equals `replaceMarkdownBody(source, generated)` for the final source. |
| T4.5 | U | Computing marker visibility leaves source and ranges unchanged. |

### T5. Copy, cut and paste

| ID | Level | Test |
|---|---|---|
| T5.1 | B | Select all, copy: the clipboard's `text/plain` equals the source exactly, including hidden markers and link URLs. |
| T5.2 | B | Triple-click a list item with bold text and two links, copy: the clipboard holds that line's full source. The bullet stays drawn and every inline marker in the line is revealed. |
| T5.3 | B | Select exactly the visible text of a bold element with Shift+arrows, copy: the clipboard holds `**text**`. |
| T5.4 | B | Double-click one word of a three-word bold element, copy: the clipboard holds the word alone. |
| T5.5 | B | Select the visible label of a link, copy: the clipboard holds `[label](url)`. |
| T5.6 | B | Cut removes the selection from the source and puts the same text on the clipboard as copy would. |
| T5.7 | B | Pasting a Markdown document with a heading, list, link, quote and code fence inserts it verbatim and styles each element. |
| T5.8 | B | Copying the whole document and pasting it into an empty Markdown draft produces an identical source. |
| T5.9 | B | Pasting text with `\r\n` line endings stores `\n`. |
| T5.10 | B | Pasting a clipboard that holds both `text/html` and `text/plain` inserts the plain text. |
| T5.11 | B | Pasting over a selection replaces it, and one undo restores the previous text. |
| T5.12 | E | Pasting an image file attaches it and inserts no text (ported from the existing send test). |
| T5.13 | E | Dropping a file on the editor attaches it and inserts no text (ported). |

### T6. Visual parity with the viewer

Compare the blurred editor with independently mounted email HTML at the same width using viewer
styles in the playground. Repeat with the real Mailspring viewer in Stage 3.

| ID | Level | Test |
|---|---|---|
| T6.1 | B | Paragraph text has the same font family, size, weight and line height in both. |
| T6.2 | B | Each heading level has the same font size and weight in both. |
| T6.3 | B | For the document in `compose-markdown.spec.ts`'s viewer-spacing test, every block's top offset from the first block differs by at most 2px between the two. |
| T6.4 | B | Paragraph, blank line, paragraph: the gap equals the viewer's gap within 1px. |
| T6.5 | B | A heading directly followed by a paragraph with no blank line has the viewer's gap. |
| T6.6 | B | List text and nested list text have the same left offset as in the viewer within 2px, and nested lists are tight. |
| T6.7 | B | Blockquote text has the viewer's left offset. The border has the same width and colour. |
| T6.8 | B | Bold, italic, strikethrough and code text have the same weight, style, decoration and font family in both. |
| T6.9 | B | With D1, three lines separated by single newlines occupy three lines in both. |
| T6.10 | B | A paragraph longer than the pane wraps and the editor has no horizontal scrollbar. |
| T6.11 | B | Five blank lines between paragraphs give the same gap as one when the cursor is elsewhere, and all five are visible when the cursor is among them. |
| T6.12 | B | Fence lines of a code block take no height when untouched. The block's height matches the viewer's `<pre>` within 2px. |
| T6.13 | B | An untouched table is drawn with the same rows, columns and cell text as the viewer's. Touching it shows the source. |
| T6.14 | B | An untouched `---` is drawn as a rule. A Setext underline is hidden. |
| T6.15 | M3 | With permission, a message with every element, sent to Fastmail and Gmail, matches the editor in structure and spacing. |

### T7. Keyboard and editing

| ID | Level | Test |
|---|---|---|
| T7.1 | E | Cmd/Ctrl+Z undoes the last typing in the editor and does not trigger the application's undo (no undo task is queued, no undo toast appears). Redo restores it. |
| T7.2 | E | Cmd/Ctrl+Enter sends the message, and the sent body includes the last character typed (ported). |
| T7.3 | E | With the Apple Mail keymap template, Cmd+Shift+D sends from the editor. |
| T7.4 | B | Tab moves focus from the editor to the next control. Shift+Tab moves it to the previous one. Neither changes the source. |
| T7.5 | B | Enter at the end of `- item` starts `- `. Enter on the empty item removes the marker and ends the list. The same for ordered items, which continue with the next number. |
| T7.6 | B | Cmd/Ctrl+] indents a list item and Cmd/Ctrl+[ outdents it. |
| T7.7 | B | Cmd/Ctrl+B on a selection wraps it in `**`. Pressed again on the same element it removes the markers. The same for Cmd/Ctrl+I with `*`. |
| T7.8 | B | Cmd/Ctrl+K on a selection produces `[selection]()` with the cursor between the parentheses. |
| T7.9 | B | Backspace over a revealed marker deletes one character and the formatting disappears. |
| T7.10 | B | Home and End move within the visual line. Cmd+Up and Cmd+Down reach the document's start and end. |
| T7.11 | B | Typing with an input method (composition events, as in `compose-inline-ime.spec.ts`) inside a bold element commits the composed text at the cursor, once. |

### T8. Composer integration

| ID | Level | Test |
|---|---|---|
| T8.1 | E | The format button switches an empty draft between Markdown and rich text and focus lands in the new editor (ported). |
| T8.2 | E | The Markdown default applies to new mail and replies, and Option/Alt gives plain text (ported). |
| T8.3 | E | Changing From keeps the source and replaces the signature shown under the editor (ported). |
| T8.4 | E | A forward keeps its formatted quote and replaced signature across pop-out (ported). |
| T8.5 | E | Returning from a pop-out shows text saved there, and does not overwrite unsaved text typed here (ported). Undo cannot restore stale pre-refresh text. |
| T8.6 | E | A draft whose body no longer matches its sidecar opens in the ordinary editor (ported fallback test). |
| T8.7 | E | While Send waits for attachments or is sending, typing changes nothing and no markers are revealed. |
| T8.8 | E | Clicking the empty composer body below the text focuses the editor with the cursor at the end. |
| T8.9 | E | A reply shows its quoted message and signature under the editor. A new message with no signature shows no frame. |
| T8.10 | E | The frame grows with its content up to 24em and scrolls beyond. It has no `allow-scripts`, and clicking a link in it does not navigate. |
| T8.11 | E | With D2, `core.composing.markdownPreview` is absent from the settings schema, and a profile that has it set starts without error. |
| T8.12 | E | A template or translation that replaces the body still drops the draft out of Markdown mode, as today. |

### T9. Platform behaviour

| ID | Level | Test |
|---|---|---|
| T9.1 | E | The editable element has `spellcheck="true"` when `core.composing.spellcheck` is on and `"false"` when off. |
| T9.2 | M | Right-clicking a misspelled word offers suggestions, and choosing one replaces the word in the source. |
| T9.3 | E | With the interface in Arabic, the editor's lines are right-to-left, list indentation and the quote border are on the right, and a line of Latin text inside is left-to-right. |
| T9.4 | B | The editable element exposes `role="textbox"`, `aria-multiline="true"` and the label "Message body". Drawn bullets are `aria-hidden`. |
| T9.5 | B | Dimmed markers have at least 3:1 contrast against the background in the default light and dark themes. |
| T9.6 | M | VoiceOver reads a line with bold text and a link without announcing hidden markers, and announces them when revealed. |

### T10. Performance

| ID | Level | Test |
|---|---|---|
| T10.1 | E | In a reply quoting about 200 KB of HTML with a few KB of Markdown already present, typing 60 characters at 40 ms intervals keeps the 95th percentile of key-to-frame time under 50 ms, with no task over 100 ms. Synchronous work stays under 16 ms at p95. The same quote DOM survives every keystroke. |
| T10.2 | B | With a 150 KB Markdown source containing every element, moving the cursor by one line updates marker visibility in under 8 ms at the 95th percentile. |
| T10.3 | B | Scrolling that source from top to bottom produces no task over 100 ms. |
| T10.4 | B | Type at the start, middle and end of the 150 KB fixture. Measure input through rendering and the host callback. Target p95 below 50 ms to the next frame and no task over 100 ms. |

### T11. Security

| ID | Level | Test |
|---|---|---|
| T11.1 | B | Typing or pasting `<img src=x onerror=…>`, `<script>` and `<iframe>` creates no such elements in the editor's DOM. The text appears literally. |
| T11.2 | B | A link with a `javascript:` destination is literal text in the editor and in the rendered email HTML. |
| T11.3 | B | Clicking, Cmd+clicking and middle-clicking a styled link opens no window and navigates nowhere. |
| T11.4 | B | A table whose cells contain `<img onerror>` and `[x](javascript:…)` draws them as literal text. |

### Integration regression suite

Port the existing Playwright flows to the accessible editor label and real keyboard input.
Keep the original scenarios in `compose-markdown.spec.ts`, `compose-markdown-handoff.spec.ts`,
`compose-fallback.spec.ts` and `compose-rich-reply.spec.ts`. Compare the actual viewer with the
editor in the spacing test. Remove preview-specific steps only if D2 is approved.

In `compose-markdown-typing.spec.ts`, separate the old preview viewport assertion from timing
and quote reuse checks so a failed layout assertion cannot obscure the baseline. Retain measurements
for synchronous work, the next frame and quote identity. Replace preview timing with editor paint
checks. Extend `markdown-renderer.spec.ts` and `draft-editing-session-spec.ts` for the approved
dialect and legacy draft behaviour.

### Release criteria

Run the standalone suite, focused integration tests, `npm run lint:check`, `npm run typecheck`,
`npm test` and packaged Playwright smoke tests. Record manual results against the tested build.
Document any remaining visual differences such as visible definitions, entity source, RTL quote
borders and recipient font choices. Keep the playground available for future regression work.
