---
title: Stop Up from skipping the empty lines at the end of a code block
priority: low
created_at: 2026-12-22T20:47:00+11:00
---

In the standalone Markdown editor, Up from below a closed code block jumps over the empty lines at the end of the code. It lands on the last line with text. The empty lines are visible, and Down stops on each of them.

The editor agent found this while checking 4355ac891. The same check skipped the lines before that change too.

## Reproduce

Checked in headless Chromium at 4355ac891. `|` is the cursor.

1. Open the draft ```` ```⏎Alpha⏎⏎⏎```⏎⏎|Bravo ````.
2. Press Up twice. The first press goes to the empty line above `Bravo`.
3. The second press goes to `|Alpha`. It should go to the empty line at the end of the code.

The same happens in a quote and in a list item. Code that ends in text is not affected. Code without any text is not either, because its closing fence always shows.

## Cause

Chromium does this without the editor. In an editable `<pre>Alpha\n\n\n\n</pre><div><br></div>`, Up from the `div` goes to `Alpha`. When text follows the line breaks, Up stops on every line. In the editor that text would be the closing fence, which is hidden while the cursor is outside the block. The code block is built at `markdown-editor/layout.ts:187`.

## Done when

- Up from below a closed code block stops on each empty line at its end, also in a quote and in a list item.
- The code block keeps its height, and copying from it gives the same text as before.
- A browser test covers it.
