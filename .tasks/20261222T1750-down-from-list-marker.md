---
title: Leave a list item with one Down press from in front of its marker
priority: low
parent: 20261222T1543-standalone-editor-feedback
created_at: 2026-12-22T17:50:40+11:00
---

In the standalone Markdown editor, Down does not leave the line when the cursor stands in front of a list marker. The first press goes to the text of the same item. Only the second press reaches the next item.

The editor agent noticed this while fixing blank lines. It is not part of the first feedback.

## Reproduce

Checked in headless Chromium at 681e3c4ba. `|` is the cursor.

| Key | Draft `- one⏎- two` |
|---|---|
| Home, after clicking in `one` | `- \|one` |
| Home | `\|- one` |
| Down | `- \|one` |
| Down | `- one⏎- \|two` |

A numbered list does the same.

## Cause

The marker hangs in a box of its own to the left of the text, so Chromium counts it as a separate line.

## Done when

- One Down press from in front of a marker reaches the next line, for bullets and numbers. Up works the same way.
- A browser test covers both keys.
