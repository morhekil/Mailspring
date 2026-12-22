---
title: Put the caret in the right place on three kinds of blank line
priority: low
parent: 20261222T1543-standalone-editor-feedback
created_at: 2026-12-22T18:01:49+11:00
---

In the standalone Markdown editor the caret shows on every blank line, but in three places it stands slightly off. The editor agent found these while fixing blank lines, after the code was frozen at 0e03d3d9c. The first two were measured at 9a34b56d0, and the styles involved have not changed since. `|` is the cursor.

## 1. Below an empty list item

The blank line is drawn over the item's line, so Down barely moves the caret.

| Draft | Down from the empty item moves the caret by |
|---|---|
| `- ⏎⏎- Alpha` | 3 px |
| `-⏎⏎⏎- Bravo` | 4 px |

In `markdown-editor/editor.css`, the rule that sets `--above` to `0em` leaves out items with `.md-line`, which have no margin below them. Adding `li:has(> .md-line)` there was not enough: walking with Down through `- ⏎⏎- Alpha⏎-⏎⏎⏎- Bravo⏎⏎- ` still failed, and the reason is not known.

## 2. Between a table and a rule

Down from the blank line to the rule moves the caret by only 2 px, because the gap between the two is 7 px. The **Every element** draft has this at lines 59 and 60.

## 3. On an empty line in a quote

In `> Alpha⏎> |` the caret stands about 4 px to the right of where the first letter appears. The space after the hidden `>` takes up width. This was seen in a picture and has not been measured.

## Done when

- Each Down press moves the caret by about one line in the first two cases. The walk from case 1 is in the drafts of `markdown-editor/tests/editor-lines.spec.ts`.
- Typing the first letter on an empty quoted line does not move the caret's starting place, checked by a browser test.
