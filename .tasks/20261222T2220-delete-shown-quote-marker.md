---
title: Make deleting a shown quote marker take the text out of the quote
priority: medium
created_at: 2026-12-22T22:20:51+11:00
---

In the standalone Markdown editor, deleting a shown `>` in front of quoted text does not change how
deep the text is quoted, or turns the markers into text. The user reported the same key on a blank
quoted line, which [the rules for quote keys](20261222T2217-simpler-quote-keys.md) cover. They do not
say what happens on a line with text.

Reproduced with real keys in Chromium at 1eb5e96ff. `|` is the cursor and `/` separates lines.
Each row starts from `> > a / > > |b`, where Home moves the cursor in front of a marker and shows it.

| Keys | Source | Shown |
|---|---|---|
| Home, Delete | `> > a / >  \|b` | `b` is still in both quotes |
| Home, Home, Delete | `> > a /  > \|b` | `b` is still in both quotes |
| Home, Backspace | `> > a / >\|> b` | `b` is still in both quotes |
| Home, Home, Backspace | `> > a\|> > b` | The markers of `b` are text |

`backspace` in `markdown-editor/commands.ts` only handles a cursor behind all markers, and
`deleteForward` only one at the end of a line. Elsewhere the browser deletes a single character. The
text stays in the quote because Markdown reads a line directly below a quoted paragraph as part of
it, even with too few markers.

## Done when

- The user has agreed what these keys do. Proposal: with the cursor in front of, between or behind
  the markers, Backspace and Delete both take the line out of one quote, as Backspace in front of the
  text does.
- Browser tests check the source, cursor and quote depth in the editor and the email for each row,
  with undo.
