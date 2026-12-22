# Markdown editor

A standalone inline Markdown editor. You write in one pane and see the formatting in place. Moving the cursor into formatted text shows its Markdown. The text you typed is the document, character for character.

It runs in a browser without Mailspring, Electron, an account or a build step, and has no runtime dependencies. Mailspring does not use it yet.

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
- **Simulate send** and Cmd/Ctrl+Enter record a send request. Nothing is sent.

### Where the email looks different

These differences are known. The email matches what Mailspring's current composer sends in each case.

- **Spaces and tabs.** The editor shows runs of them as you typed them. In the email they collapse to one space, except in code. The **Blank lines and tabs** draft shows this.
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

## Modules

| File | Public API | Responsibility |
|---|---|---|
| `parser.ts` | `parse(source)` | Describes blocks, inline elements and delimiters by range, and keeps the source |
| `email.ts` | `renderEmail(document)` | Produces the HTML fragment to send |
| `editor.ts` | `mount(element, options)` | Input, selection, history and which markers show |
| `playground/` | | The page around the editor. Uses the public APIs only |
| `server.ts` | | Serves this directory and strips types from TypeScript files |

[PARSER.md](PARSER.md) describes the supported Markdown, the document tree, and where the email differs from Mailspring's current renderer.

Node and the browser both run the TypeScript files directly. Import files with their `.ts` extension, use `import type` for types, and avoid syntax that needs compiling, such as enums and parameter properties.
