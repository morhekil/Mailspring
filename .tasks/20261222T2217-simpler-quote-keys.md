---
title: Make Enter and Backspace in quotes follow a few simple rules
status: in-progress
priority: high
created_at: 2026-12-22T22:17:18+11:00
---

User feedback on the standalone Markdown editor, reproduced in headless Chromium at 1eb5e96ff.

**Paused.** The user now wants the keys to match the installed Lettera app, so the rules below are to be replaced. Wait for the new rules before changing code or expected results. Nobody is to operate Lettera.

Built from the rules below so far: Enter (bc64aaed3), Backspace on a blank quoted line (cfe5c9cb3) and separators with Backspace (the commit before this note). Not built: Delete, the unit test for the checks in the table, and the text of "How quotes work" in the README.

`|` is the cursor. The draft has no final newline:

```
> I'm worried the workshops are too short.
>
> > Last year they ran over by half an hour.
> > Can we start them earlier?
```

## Reported

`A` is the first line, `B` is "Last year…" and `C` is "Can we…". `/` separates lines, and `(empty)` is a line without any characters. All sources start with `> A / >`.

1. **Enter in front of C never leaves the quote.** `> > B / > > |C`, then `> > B / > > / > > |C`, then one more `> >` with each press. The user expects the second press to take C out of one quote.
2. **Backspace on a blank quoted line adds a line.** After one Enter, Up shows the `>` markers. Backspace turns `> > B / > >| / > > C` into `> > B / > / >| / > > C`.
3. **Backspace puts C back into the quote.** Enter three times after B gives `> > B / > / | / > > C`. Click in front of C and press Backspace four times:
   - `> > B / > / (empty) / > |C`
   - `> > B / > / (empty) / |C`
   - `> > B / > / |C`
   - `> > B / >|C`, shown as `>Can` in both quotes. More presses repeat the last three steps forever.

## Causes, in `markdown-editor/commands.ts` at 1eb5e96ff

- `enter` (line 17) leaves a quote only from a line without text. Text behind the cursor always means "continue".
- `backspace` (line 60) treats a blank quoted line as text to take out, and `leaveQuote` then adds a separating line.
- `backspace` (line 61) does nothing special without a marker in front of the cursor. The browser then deletes only the line ending, so C lands behind the `>` of the blank line. That line was what separated C from B. Without it, CommonMark's lazy continuation makes C part of B's paragraph.
- `deleteForward` (line 77) has the same fault from the other side.

## Proposed rules

The level of a line is the number of borders shown beside it, whether or not it has all its `>` markers. A line is blank if it has nothing except `>` and spaces.

1. **Enter** starts a new line at the same level. At the start of a quoted line that is empty, or that has a blank line above it, Enter takes the line out of one quote instead.
2. **Backspace at the start of a line with text** takes it out of one quote. Outside all quotes it removes the blank line above, or joins the line above if that has text.
3. **Backspace on a blank line** removes the line. If the draft starts with it or the quote does, it removes one marker.
4. **Separator:** taking a line out of a quote adds one blank line only if there is text of a deeper level directly above. No key removes the last separator on its own. In front of the text below, Backspace joins the two texts. On the separator, Backspace only moves the cursor up.
5. **Delete** does the same from the other side.
6. **Unchanged:** Shift+Enter always stays at the level. Backspace right after Enter or Shift+Enter takes that key back exactly. Lists and code blocks in quotes keep their own rules.

No key changes the level of a line other than the one at the cursor, except for lazy lines of the same paragraph and text that is joined.

## Evidence for the rules

A prototype outside the repository was run on every draft of four lines at levels 0 to 2, with and without text, from each line (16,384 cursor places). Lists and code were not part of this run.

| Check | 1eb5e96ff | Proposed |
|---|---|---|
| Level + 1 presses of Enter leave all quotes | 4,514 fail | 0 |
| Repeated Backspace reaches the start of the draft | 804 fail | 0 |
| Backspace never moves its own line deeper, unless it joins text | 802 fail | 0 |
| Backspace does not move another line | 165 fail | 0 |
| Delete does not move another line | 2,348 fail | 0 |

Four of the 159 cases in `tests/commands.test.ts` state the old behaviour and would change: lines 68, 181, 182 and 188. In `tests/commands.spec.ts`, lines 147-154 would change too. The browser suite has not been run against the prototype.

## Done when

- The keys follow the new rules.
- Both reported sequences pass as browser tests with real keys and clicks, checking the source, the level and the visible text after every press.
- The checks in the table run as a unit test, together with lists and code in quotes.
- "How quotes work" and the key table in `markdown-editor/README.md` state the rules.
