---
title: Keep a numbered item after unindented wrapped text in its list
priority: medium
created_at: 2026-12-22T23:08:17+11:00
---

In the standalone Markdown editor, a numbered item loses its list formatting when the item above it wraps onto a line without indentation. Its number then shows as text, in the editor and in the email.

QA found this in the final run for the Lettera quote and list keys, at f3496b0ce.

## Example

```
1. First item that wraps
onto this line.
2. Second item.
```

| | Result |
|---|---|
| Before 94977048d | A list with two items |
| Since 94977048d | A list with one item, then one paragraph: "onto this line." and "2. Second item." |

This small case is derived from the file below and the parser code. It has not been run on its own.

## Impact

Drafts that are pasted or loaded with hard-wrapped, unindented lists are affected. No text is lost, but the reader sees a broken list. A bullet, or an item with the number 1, still starts a new list after such a line. Text wrapped with indentation is not affected.

## Evidence

The emails of 2,007 Markdown files were compared between 4355ac891 and f3496b0ce. 53 differ, all of them files with unindented or unmarked continuation lines. In one of them an item turned into text: `node_modules/ast-types-flow/README.md`. Its email now has:

```html
<p>disjoint union cannot be properly refined. For now we have to duplicate the<br>
complete definitions.<br>
2. Each entry in a disjoint union has to be structurally unique or Flow will<br>
```

## Cause

- 94977048d keeps a line in an item only if it is indented to the item's text. The user decided this, to match Lettera. The wrapped line is therefore a paragraph below the list.
- `readListMarker` in `markdown-editor/block-parser.ts` lets only an item with the number 1 interrupt a paragraph, as [CommonMark](https://spec.commonmark.org/0.31.2/#list-items) does. This keeps a line such as "14. is the number" from starting a list. Before 94977048d the wrapped line belonged to the item, so the rule did not apply.

What Lettera does with this draft has not been observed.

## Related

- "How quotes work" in [the editor's README](../markdown-editor/README.md) has the rule for unindented lines.
- [Enter in code in a list](20261222T1757-enter-in-code-in-list.md) also loses the indentation that keeps a line in its item.

## Done when

- The second item in the example is a list item with the number 2, in the editor and in the email.
- "onto this line." stays outside the first item.
- Ordinary text such as "The answer is⏎14. is the number" does not become a list.
