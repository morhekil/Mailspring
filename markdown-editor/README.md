# Markdown editor

A standalone inline Markdown editor. You write in one pane and see the formatting in place. Moving the cursor into formatted text shows its Markdown. The text you typed is the document, character for character.

The playground runs in a browser without Mailspring, Electron, an account or a build step. Mailspring's Markdown composer uses the same editor, parser and email renderer. The shared modules have no third-party runtime dependencies.

## Try it

You need Node 22.18 or later.

```bash
npm install    # once, from the repository root
cd markdown-editor
npm start
```

Open <http://127.0.0.1:4173>. The server listens on your own computer only. The page has no way to send mail or upload what you write.

Edits to the source files appear when you reload the page. Restart the server after changing `server.ts`.

### What you can do there

- **Draft** opens a blank draft or a sample, and keeps your edits to each one until you reload the page. **Reset draft** returns to the original text. To link to a sample, copy the address, such as `/#reply`.
- **Theme** and **Width** change how the message looks. **Narrow** gives the message and the email a 20rem text column.
- **Check spelling** and **Read-only** set the flags a mail composer would set.
- The inspector shows the exact source, the email as Mailspring's message view styles it, and the email HTML. Clicking its tabs leaves your selection alone.
- **Host** simulates another window saving the draft, and lists the edits, files and send requests that the editor passes on. Files you paste or drop appear under the message.
- A drag that starts in the margin beside the text selects from the start of that line, or from its right end in right-to-left text. A click there puts the cursor on the line, and a click below the text puts it at the end of the draft.
- **Simulate send** and Cmd/Ctrl+Enter record a send request. Nothing is sent.

### Keys

Use Cmd on a Mac and Ctrl elsewhere.

| Key | What it does |
|---|---|
| Enter in a list | Starts the next item. On an empty item it ends the list, or returns to the outer one. In a quote the line then stays in the quote |
| Enter in a quote | Starts a new line at the same level. On a blank quoted line it leaves one quote |
| `>` at the start of a line | Puts the line one quote deeper at once. It needs no space, and a space typed right after it is left out. In the middle of text and in code it is an ordinary character |
| Shift+Enter in a quote or list | Starts a new line outside every quote and list. The text behind the cursor moves there. In code it adds a line of code |
| Backspace at the start of a list item | Removes its marker |
| Backspace at the start of a quoted line | Takes the line out of one quote if it is deeper than the line above. Otherwise it joins the line above and takes its level |
| Delete at the end of a line | Joins the next line without its `>` markers. The text takes the level of the cursor's line |
| Keys that delete the word or line before the cursor | Do the same as Backspace in these places |
| Keys that delete a word or a line | Stay on the line. A bold phrase or link with hidden Markdown is deleted whole, or the deletion stops beside it. At the edge of a line only the line break goes |
| Home and End, or Cmd+Left and Cmd+Right on a Mac | Go to the start and end of the line on screen, past Markdown hidden at its end. Ctrl+A and Ctrl+E do the same on a Mac |
| Home again at the start of a list item | Goes in front of its marker and shows it. With several list markers, each press passes one more |
| Cmd+Up and Cmd+Down on a Mac, Ctrl+Home and Ctrl+End elsewhere | Go to the very start and end of the draft. If it starts with a list, the cursor lands in front of the first marker |
| Shift with any of the keys above that move the cursor | Extends the selection |
| Cmd/Ctrl+A | Selects the whole draft with its hidden Markdown, so typing over it leaves nothing behind |
| Cmd/Ctrl+Z, and with Shift | Undoes an edit, and redoes it. Characters typed without a pause of more than a second are undone together, but each change of the quote level is undone on its own. Ctrl+Y also redoes, except on a Mac |
| Cmd/Ctrl+] and Cmd/Ctrl+[ | Indent and outdent the selected items with everything in them. The first item of a list has nothing to go under, so it stays |
| Cmd/Ctrl+B and Cmd/Ctrl+I | Add bold or italics to the selection, or remove them when it is exactly the formatted text. Selecting only part of a bold phrase changes nothing |
| Cmd/Ctrl+K | Makes a link of the selection and puts the cursor where the address goes |
| Tab and Shift+Tab | Leave the editor. Coming back returns to the last cursor position or selection, unless you click somewhere else in the draft |

#### How quotes work

The keys work as in Lettera. **The level of a line is the number of `>` in front of it**, and it shows as that many borders. These `>` never show, and the cursor goes straight to the text behind them. No key changes the level of another line, unless it joins the two.

- **Enter** keeps the level if the line has text, wherever the cursor is. On a blank quoted line it removes one `>`. When the last `>` goes and the line above is quoted, it also leaves an empty line in between.
- **Backspace at the start of a line** compares the line with the one above. A deeper line loses one `>`. Any other line joins the one above and takes its level.
- **Delete at the end of a line** joins the next line, which takes the level of the cursor's line. Here the editor differs from Lettera, which can leave a `>` in the text.

In these examples `|` is the cursor. This is Enter pressed three times at the end of a nested quote:

| Start | Enter | Enter | Enter |
|---|---|---|---|
| `> > One\|`<br>`> > Two` | `> > One`<br>`> > \|`<br>`> > Two` | `> > One`<br>`> \|`<br>`> > Two` | `> > One`<br><br>`\|`<br>`> > Two` |

Then Backspace pressed in front of `Two`, below the two empty lines:

| Start | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| `> > One`<br><br><br>`> > \|Two` | `> > One`<br><br><br>`> \|Two` | `> > One`<br><br><br>`\|Two` | `> > One`<br><br>`\|Two` | `> > One`<br>`\|Two` | `> > One\|Two` |

- **For a blank line inside a quote**, write the text below it first and press Enter in front of that text.
- **A list inside a quote** follows the list rules. Enter on an empty item removes only its bullet, so the next Enter leaves the quote. A quote inside a list item follows the quote rules, and leaving it stays in the item.
- **In a code block inside a quote**, Enter always adds a line of code. Close the block with its three backticks to leave it.
- **Other Markdown programs** can read text directly below a quote as part of it, even without a `>` ([CommonMark calls this laziness](https://spec.commonmark.org/0.31.2/#block-quotes)). The editor and its email do not. That is why Enter leaves an empty line below a quote.

#### How lists continue

A line below a list item belongs to the item only if it starts with spaces, as many as it takes to reach the item's text. That is two spaces below `- `, three below `1. ` and four below `10. `. Without them the line is outside the list, in the editor and in the email.

An ordered list can resume below that paragraph when the marker uses the next displayed number and the same punctuation (`.` or `)`). For example, `1. One`, `Unindented text` and `2. Two` on consecutive lines display as item 1, a paragraph, and a new list starting at 2. A blank line between the first list and the paragraph ends that numbering context.

To write a second line in an item, press Shift+Enter and type the spaces:

| In the item | Outside the list |
|---|---|
| `- One`<br>`··Two` | `- One`<br>`Two` |

Each `·` stands for a space. In a quoted list the spaces come after the `>`, so type `>` first: `> - One`, then `>   Two`. Only the first space after a typed `>` is left out, so type three.

This matches Lettera. Other Markdown programs can read a line without the spaces as part of the item, so leave a blank line above it if the draft goes to one of them. A draft that you open is never changed.

In a code block inside an item, Enter and Shift+Enter add a line of code and indent it for you, also on an empty line of a block that is not closed yet. Close the block with its three backticks to leave it with Enter.

#### Blank lines

Every blank line is as high as a line of text, in the editor and in the email. That includes the first one and the last one, and it does not matter where the cursor is.

- **Only blank lines separate text.** A heading or list without a blank line below it stands directly above the next line. Only a horizontal rule has a little space of its own.
- **A link definition** such as `[1]: https://example.com` is not in the email, and neither is one blank line above it.
- **An empty draft** gives an empty email.

### Copy, cut and paste

The clipboard holds Markdown as plain text, never as formatted text.

- **Copying a whole label** takes its Markdown along: selecting all of a bold phrase copies `**phrase**`, and selecting all of a link's text copies `[text](address)`. Selecting all the text on a list item's first line copies its `- ` or `1. ` too.
- **Copying a whole heading** takes its `#` along, or the line of `=` or `-` under it. This also works when the selection goes on into the blocks after the heading. Part of a heading is copied alone.
- **Selecting past a label with the mouse** includes its hidden Markdown. If you triple-click a line that ends in a link, or drag from the text before a bold word to its end, typing replaces the address or the `**` too. A drag that goes past a heading includes its `#`.
- **Any other selection** is copied exactly. Part of a label is copied alone. The text of a quote is copied without its first `>`, unless the selection starts above the quote or is the whole draft.
- **Cut and drag** remove what they copy. Typing, deleting or pasting over a label alone replaces the selected text only, so a link keeps its address.
- **Paste** inserts plain text, even when the clipboard also has formatted text. Windows line endings become `\n`. Tabs, spaces and blank lines stay as they are.
- **Files and copied images** go to the host, and no text is inserted. Cells copied from a spreadsheet come with a picture of themselves, and are pasted as text.

### Where the email looks different

These differences are known. The email matches what Mailspring's Markdown composer sends in each case.

- **Spaces and tabs.** The editor shows runs of them as you typed them. In the email they collapse to one space, except in code. The **Blank lines and tabs** draft shows this. Blank lines look the same in both.
- **Hebrew, Arabic and other right-to-left text.** The editor aligns each line, quote border and list by its own text. The email does not state a direction, so mail programs that assume left-to-right align these lines to the left and can put the final full stop on the wrong side. Quote borders in the email are always on the left. The **Languages and emoji** draft shows this.
- **Link colour.** On a light background the editor uses a darker blue than Mailspring's message view, whose links are too faint to edit comfortably. Each mail program picks its own colour.

## Test it

Run these from `markdown-editor/`.

| Command | What it checks |
|---|---|
| `npm test` | Parser, email renderer, marker rules and server, in Node |
| `npm run test:browser` | Editor and playground, in Chromium. Uses the running server or starts one |
| `npm run typecheck` | Types |
| `npm run lint:check` | Lint and formatting. `npm run lint` fixes what it can |

The browser tests need Playwright's Chromium. Install it once with `npx playwright install --only-shell chromium`. With Playwright 1.59 on Node 26, the install can hang after the download reaches 100%; stop it and run the install with Node 22 or 24. To run part of the suite, add a file or a name: `npm run test:browser -- playground` or `npm run test:browser -- -g "read-only"`.

`PORT` moves the server and the browser tests to another port, for example to test a copy of an earlier commit while the usual server keeps running.

Browser tests of the editor use `/harness.html`, a bare page that provides `window.harness` with `mount`, `parse` and `renderEmail`, and mounts nothing.

### Enter in a long draft

Run the Enter measurement on its own with `npm run test:browser -- tests/performance.spec.ts -g 'measures Enter' --workers=1 --trace=off`. When comparing revisions, give each checkout its own `PORT` so Playwright starts the server for that checkout. The test times 40 presses at the start of the same 150,510-byte draft, from `keydown` to a callback after the next frame. It checks the exact source after each Enter and restores the source and caret with Undo before the next sample. The printable-key, cursor and scroll limits apply in their own tests.

Measured on an Apple M1 Max with macOS 26.6.2 and headless Chromium 147.0.7727.15. All times are in milliseconds. A slash separates two runs of the same revision.

| Standalone code | Median | p95 | Max |
|---|---:|---:|---:|
| `d34fcec51` | 23.7 / 23.8 | 31.9 / 29.5 | 43.3 / 38.9 |
| `13922d875`, before persistent blank lines | 26.5 | 43.2 | 50.3 |
| `9a34b56d0`, where blank lines start taking space | 42.3 | 46.6 | 61.1 |
| `0e03d3d9c`, the reported slow build | 43.5 | 60.3 | 72.5 |
| `a44a9c4cd`, the integrated editor | 37.2 / 35.1 | 51.6 / 43.9 | 62.0 / 51.2 |
| `a44a9c4cd` with blank lines positioned out of flow for diagnosis | 23.1 | 31.5 | 41.5 |

The 15.8 ms median increase at `9a34b56d0` comes from the blank-line stylesheet change. At the start of a draft, Enter inserts a line that takes up vertical space and moves the blocks below it. Separate measurements inside the key handler put median parsing at 7.4–7.7 ms, DOM updates at 4.1–4.2 ms, and selection and scroll at 0.3–0.5 ms each across the baseline, integrated editor and out-of-flow control. The slower build spends the extra time getting the changed layout to the next frame.

`4355ac891` simplified the spacing so each blank line has the same height, and integration added layout containment for most groups. Taking blank lines out of flow recovered the baseline timing and removed the line's space. The editor keeps that space so the caret moves down on Enter and the line stays visible when the caret moves away. That spacing also matches the email. The [composer typing and standalone scrolling results](../docs/fork/markdown-compose-performance.md) cover the printable-key and scrolling checks.

## Modules

| File | Public API | Responsibility |
|---|---|---|
| `parser.ts` | `parse(source)` | Describes blocks, inline elements and delimiters by range, and keeps the source |
| `email.ts` | `renderEmail(document)` | Produces the HTML fragment to send |
| `editor.ts` | `mount(element, options)` | Input, selection, history and which markers show |
| `commands.ts` | `enter`, `keyCommands` and others | What Enter, Backspace, Delete and the shortcut keys change in the source |
| `playground/` | | The page around the editor. Uses the public APIs only |
| `server.ts` | | Serves this directory and strips types from TypeScript files |

[EDITOR.md](EDITOR.md) describes what a page that embeds the editor can rely on, how an edit works, and the files behind `mount`. [PARSER.md](PARSER.md) describes the supported Markdown, the document tree, and where the email differs from the historical Mailspring renderer.

Node and the browser both run the TypeScript files directly. Import files with their `.ts` extension, use `import type` for types, and avoid syntax that needs compiling, such as enums and parameter properties.
