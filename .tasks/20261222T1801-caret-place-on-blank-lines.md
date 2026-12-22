---
title: Put the caret where the text starts on an empty line in a quote
priority: low
parent: 20261222T1543-standalone-editor-feedback
created_at: 2026-12-22T18:01:49+11:00
---

In the standalone Markdown editor the caret shows on every blank line. On an empty line in a quote it stands slightly off. `|` is the cursor.

In `> Alpha⏎> |` the caret stands about 4 px to the right of where the first letter appears. The space after the hidden `>` takes up width. This was seen in a picture and has not been measured.

## Done when

- Typing the first letter on an empty quoted line does not move the caret's starting place, checked by a browser test.
