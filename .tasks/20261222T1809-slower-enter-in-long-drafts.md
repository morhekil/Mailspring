---
title: Find why Enter takes twice as long in a long draft
priority: low
parent: 20261222T1543-standalone-editor-feedback
created_at: 2026-12-22T18:09:59+11:00
---

In the standalone Markdown editor, Enter in a long draft takes about twice as long as before the first feedback was fixed. QA measured the time to the next frame:

| Draft | d34fcec51 | 0e03d3d9c |
|---|---|---|
| 150 KB | 26–30 ms | 50–58 ms |
| 50 KB | not reported | 19 ms |
| 20 KB | not reported | 9 ms |

The plan sets no target for Enter. Typing a character has a target of 50 ms and stays under it at 0e03d3d9c, at 27–36 ms (p95) in the 150 KB draft.

The cause is not known. The changes in between include the quote keys, the line breaks that Backspace can take back, and the layout that gives blank lines their own space.

## Done when

- The cause is known, and Enter in the 150 KB draft is as fast as at d34fcec51, or the reason to accept the difference is written down.
- `markdown-editor/tests/performance.spec.ts` measures Enter.
