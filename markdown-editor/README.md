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

## Test it

Run these from `markdown-editor/`.

| Command | What it checks |
|---|---|
| `npm test` | Parser, email renderer, marker rules and server, in Node |
| `npm run test:browser` | Editor and playground, in Chromium. Uses the running server or starts one |
| `npm run typecheck` | Types |
| `npm run lint:check` | Lint and formatting. `npm run lint` fixes what it can |

The browser tests need Playwright's Chromium. Install it once with `npx playwright install chromium`. To run part of the suite, add a file or a name: `npm run test:browser -- playground` or `npm run test:browser -- -g "read-only"`.

Browser tests of the editor use `/harness.html`, a bare page that provides `window.harness` with `mount`, `parse` and `renderEmail`, and mounts nothing.

## Modules

| File | Public API | Responsibility |
|---|---|---|
| `parser.ts` | `parse(source)` | Describes blocks, inline elements and delimiters by range, and keeps the source |
| `email.ts` | `renderEmail(document)` | Produces the HTML fragment to send |
| `editor.ts` | `mount(element, options)` | Input, selection, history and which markers show |
| `playground/` | | The page around the editor. Uses the public APIs only |
| `server.ts` | | Serves this directory and strips types from TypeScript files |

Node and the browser both run the TypeScript files directly. Import files with their `.ts` extension, use `import type` for types, and avoid syntax that needs compiling, such as enums and parameter properties.
