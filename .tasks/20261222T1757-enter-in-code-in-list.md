---
title: Keep Enter on an empty line inside a list item's code block
parent: 20261222T1543-standalone-editor-feedback
created_at: 2026-12-22T17:57:15+11:00
---

In the standalone Markdown editor, a second Enter in an unclosed code block inside a list item drops the indentation. What is typed next leaves the item and its code.

QA found this in the regression at c8b044801. It is not part of the first feedback, and d34fcec51 behaves the same.

## Reproduce

Checked with `enter` from `commands.ts` at 1e7845afe. `|` is the cursor.

| Draft | After Enter | Expected |
|---|---|---|
| ``- ```⏎  one⏎  \|`` | ``- ```⏎  one⏎  ⏎\|`` | ``- ```⏎  one⏎  ⏎  \|`` |
| ``- a⏎⏎  ```⏎  one⏎  \|`` | The same loss of indentation | The two spaces stay |
| ``- ```⏎  one⏎  \|⏎  ``` `` | Correct already, because the block is closed | |

Shift+Enter does the same. In a quote both keys work.

## Cause

`markdown-editor/commands.ts:556` `pathTo` leaves out the blank lines at the end of every element, with `contentEnd` at line 537. An unclosed code block owns those lines, so the cursor counts as outside the item. `enter` (line 23) and `lineBreak` (line 43) then return `null`, and the editor inserts a plain line break.

## Done when

- Both keys keep the indentation on empty lines of an unclosed code block in an item, also in a nested item and in a list in a quote.
- Enter below a finished item is still ordinary.
- Unit tests cover source and parse result, and a browser test types the example.
