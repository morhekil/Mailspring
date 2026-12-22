---
title: Make the quote keys work as in Lettera
status: in-progress
priority: high
created_at: 2026-12-22T22:17:18+11:00
---

User feedback on the standalone Markdown editor, reproduced in headless Chromium at 1eb5e96ff.

The keys now follow the behaviour that the editor agent observed in the installed Lettera app. "How quotes work" in `markdown-editor/README.md` has the rules and both reported sequences.

## State

- Done: Enter, Shift+Enter, Backspace, Delete, `>`, one undo step per level, empty items in quoted lists, and the parser and email, where only written `>` markers set the level.
- `tests/quote-levels.test.ts` checks each key at 24,576 cursor places against a model of the rules. `tests/quote-list-keys.test.ts` covers lists and code.
- Open: hidden quote markers and navigation (editor agent), text typed below a quoted list (parser agent), the browser regression file and the final full run (QA).

## Limits on testing

Use only isolated headless Chromium, screenshots and a virtual clipboard. No visible windows, focus stealing, desktop input, real clipboard, or use of the user's tab. Checks that need a foreground window stay pending.

## Done when

- Both reported sequences pass as browser tests with real keys, checking the source, the level and the visible text after every press.
- No quote marker shows at any step.
- QA's full run passes.
