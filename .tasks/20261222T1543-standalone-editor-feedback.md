---
title: Fix the first feedback on the standalone Markdown editor
status: in-progress
priority: high
created_at: 2026-12-22T15:43:36+11:00
---

Oleg tried the playground at d34fcec51 and reported the first four problems below. This covers the standalone editor in `markdown-editor/` only. Putting it into Mailspring (Stage 3 of the plan) still needs Oleg's approval.

All line numbers below are for d34fcec51.

## 1. The cursor and new lines do not show (editor agent)

- Pressing Up or Down onto an empty line makes the cursor disappear.
- After pressing Enter five times, the new lines show only once the cursor moves.

Existing tests check only source offsets (`tests/editor-reveal.spec.ts:55-73`) and that the cursor is inside the pane (`tests/editor-scroll.spec.ts:30-40`).

## 2. Quote keys (UI agent)

Enter breaks a quote in two, and text typed after it only looks like it left the quote. `commands.ts:19` and `commands.ts:35` leave everything outside a list to the browser's plain newline.

| Draft | Keys | Result at d34fcec51 |
|---|---|---|
| `> > Last year.⏎>⏎> Can we?`, cursor after `year.` | Enter | The outer quote splits in two |
| The same | Enter, `new` | `new` has no `>` but Markdown still reads it as part of the inner quote |
| `> one`, cursor at the end | Enter, `two` | `> one⏎two`, still in the quote |

Agreed behaviour:

- Enter continues the quote at the same depth, also in the middle of a line and in code.
- Enter on an empty quoted line leaves one level. Text typed next is outside that level when parsed, so a blank line at the outer depth has to separate them. CommonMark lets a paragraph [continue without its `>`](https://spec.commonmark.org/0.31.2/#block-quotes).
- Shift+Enter always continues at the same depth, also on an empty line, so a quote can hold a blank line.
- Backspace right after a continuation restores the earlier source and cursor.
- Any other Backspace at the start of quoted text removes one level. Lists keep their own rules.

Checks: unit tests for source and parse result, browser tests with real keys including undo and redo, and a screenshot of the reply sample.

## 3. Gap in the outer quote border (QA)

Oleg's screenshot shows the outer border broken between "Last year they ran over by half an hour." and "Can we start them earlier?" after Enter and Backspace. In headless Chromium the pixels after both keys match the original. The existing border check uses static text (`tests/visual-parity.spec.ts:200-208`).

## 4. Selecting and copying from a heading (parser and editor agents)

Dragging from `## Budget` through the table to the next paragraph leaves `##` outside the highlight, and Cmd+C leaves it out of the copy. No test selects across blocks from a heading (`tests/clipboard.test.ts:15-60`, `tests/editor-mouse.spec.ts:131-150`).

## 5. Blank lines in the email (parser agent)

Oleg decided that pressing Enter several times must leave visible space in the email too, not only in the editor. At d34fcec51 the email drops extra blank lines.

- Every blank line the writer adds keeps its space, including the first one at the end of a draft or quote.
- The space matches the height of those lines in the editor.
- An empty draft stays an empty email.
- This assumes nothing about how Mailspring adds a signature. That belongs to Stage 3.

## Progress

| Problem | Fixed in |
|---|---|
| 1. Cursor and new lines | 13922d875, 9a34b56d0, 0e03d3d9c |
| 2. Quote keys | 6b6392d4a, bb65dec8e, d8ca9ddd9, 10b9a03f3, e6a389d6d |
| 3. Gap in the quote border | The quote keys, and 9a34b56d0 for empty lines |
| 4. Heading selection | 3f92b0f2c, 531ff94ad |
| 5. Blank lines in the email | 8957ca032, c231af616, 1e7845afe |

Enter in a quote caused the gap: it added a line without a `>`, which split the outer quote. With the original source the border was always whole.

QA's final regression at 0e03d3d9c passed: 345 unit tests, 367 browser tests, 4 performance tests, the type check and 179 checks of QA's own. All 21 drafts that QA compared look the same in the editor and the email.

In the 150 KB draft, typing takes 35.9 ms at the start, 28.4 ms in the middle and 27.1 ms at the end (p95, target 50 ms), and a cursor move takes 2.9 ms (target 8 ms). Enter takes 50–58 ms there and took 26–30 ms at d34fcec51.

## Done when

- Each problem has a test that failed before its fix.
- `npm test`, `npm run test:browser`, `npm run typecheck` and `npm run lint:check` pass.
- `markdown-editor/README.md` describes the new keys and copying.
- QA has checked all five in a visible browser.
