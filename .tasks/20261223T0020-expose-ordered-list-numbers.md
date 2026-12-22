---
title: Expose ordered-list numbers in the Markdown composer
status: backlog
parent: task_e9c6b33cb943
created_at: 2026-12-23T00:20:34+11:00
---

[Stage 3](../plans/markdown-inline-editor.md#stage-3--embed-the-approved-build-in-mailspring) Chromium accessibility capture at `/private/tmp/mailspring-stage3-t96.KQ7Rvb/ax.txt`, lines 14–22, exposes the list and item text but omits the displayed ordinal from `5. five`. VoiceOver speech has yet to be checked. A reader relying on list position alone loses the authored start number in references to a numbered step. This is separate from T9.6's check of inline Markdown punctuation.

In the shared checkout at `1b212f868` with Stage 3 in progress, [the layout](../markdown-editor/layout.ts#L173) emits an `ol` without the parser's start value. [The item layout](../markdown-editor/layout.ts#L223) gives the visible marker its counter, and [the DOM builder](../markdown-editor/view.ts#L313) hides that marker from assistive technology. [The browser platform test](../markdown-editor/tests/platform.spec.ts#L10) checks that bullet glyphs are silent, and [the list test](../markdown-editor/tests/editor-blocks.spec.ts#L61) explicitly expects the decimal marker to be hidden. Neither checks that the ordered-list ordinal is available separately.

Keep the visible marker and source mapping intact. Try carrying the parser's start value on the existing native `ol`, as [the email renderer](../markdown-editor/email.ts#L37) does. Verify whether this supplies the displayed ordinals in the accessibility tree and in VoiceOver. If the attribute alone is insufficient, test exposing the computed ordinal on the existing list item without adding editable text or replacing the item's accessible content. Verify a list that starts at 5, the next item, and a nested list. When raw syntax is revealed, check for duplicate numbering. Check caret movement, backwards selection and source-exact copy alongside the speech test.
