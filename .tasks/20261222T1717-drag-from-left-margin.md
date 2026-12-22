---
title: Select text when a drag starts in the left margin of the playground
parent: 20261222T1543-standalone-editor-feedback
created_at: 2026-12-22T17:17:00+11:00
---

In the standalone Markdown editor's playground, a drag that starts in the white margin left of the text selects nothing. One pixel left of the text is enough. Someone aiming for the start of a line can easily press there.

The parser agent found this while testing heading selection. It is older than the feedback fixes: the code is the same at d34fcec51.

## Reproduce

1. Run `npm start` in `markdown-editor/` and open `http://127.0.0.1:4173/#reply`.
2. Press the mouse just left of "Hi all" or "Venue" and drag right or down.
3. Nothing is selected.

## Where

- `markdown-editor/playground/playground.css:179-186` gives `#surface`, the box around the editor, a padding of 1.25rem. That padding is the margin.
- `markdown-editor/playground/playground.ts:142-146` handles a mouse press on `#surface`. It cancels the press and puts the cursor at the end of the draft, so the browser never starts a selection.

The handler is there for clicks below the text, which `markdown-editor/tests/playground.spec.ts:126` checks. That has to keep working.

## Done when

- A drag from the left margin selects from the start of the line beside it.
- Clicking below the text still puts the cursor at the end.
- A browser test covers the drag, in a left-to-right and a right-to-left draft.
