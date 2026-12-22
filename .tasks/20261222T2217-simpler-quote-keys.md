---
title: Make the keys for quotes and lists work as in Lettera
status: in-progress
priority: high
created_at: 2026-12-22T22:17:18+11:00
---

User feedback on the standalone Markdown editor, reproduced in headless Chromium at 1eb5e96ff.

The keys now follow the behaviour that the editor agent observed in the installed Lettera app. "How quotes work" in `markdown-editor/README.md` has the rules and both reported sequences.

## State

- Done: Enter, Shift+Enter, Backspace, Delete, `>`, one undo step per level, empty items in quoted lists, and the parser and email, where only written `>` markers set the level.
- `tests/quote-levels.test.ts` checks each key at 24,576 cursor places against a model of the rules. `tests/quote-list-keys.test.ts` covers lists and code.
- Done: text typed below a quoted list stays outside the item (9257aa1ec), as observed in Lettera.
- Done: quote markers never show, and the cursor and the ends of a selection stay behind them.
- Open: the browser regression file and the final full run (QA).
- Done: Shift+Enter is a plain line break in lists too, so the new line leaves the list and the quote.
- Done: a line below an item of any list belongs to the item only if it is indented to the item's text (94977048d). The user decided that lists match Lettera too.

## Limits on testing

Use only isolated headless Chromium, screenshots and a virtual clipboard. No visible windows, focus stealing, desktop input, real clipboard, or use of the user's tab. Checks that need a foreground window stay pending.

## Done when

- Both reported sequences pass as browser tests with real keys, checking the source, the level and the visible text after every press.
- No quote marker shows at any step.
- QA's full run passes.
