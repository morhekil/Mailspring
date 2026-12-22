---
title: Keep text typed on a blank line below a quote out of the quote
priority: high
created_at: 2026-12-22T22:19:50+11:00
---

In the standalone Markdown editor, text typed on the only blank line below quoted text joins the
quote, although no border is drawn beside that blank line. The email has the same result, so a
writer's reply can be sent as part of the quote.

Reproduced with real clicks and keys in Chromium at 1eb5e96ff. `|` is the cursor and `/`
separates lines.

| Click on the blank line in | Type | Source | Shown |
|---|---|---|---|
| `> a / \| / After` | x | `> a / x\| / After` | `x` and `After` are both in the quote |
| `> > a / >\| / > b` | x | `> > a / >x\| / > b` | `x` and `b` are both in the inner quote |

CommonMark reads text directly below a quoted paragraph as part of it (lazy continuation). The blank
line was what kept the two apart. The keys in
[Make Enter and Backspace in quotes follow a few simple rules](20261222T2217-simpler-quote-keys.md)
keep such a separator, but typing, pasting and input methods still use it up. The same happens below
a list item.

## Done when

- Text typed, pasted, dropped or composed on a blank line has the level that was drawn there, in the
  editor and the email, and the text below keeps its level.
- Lines of a quote that lack their markers when the draft is opened stay as they are.
