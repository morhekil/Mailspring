---
title: Collapse reply quotes when switching from Markdown to rich text
created_at: 2026-12-24T00:16:18+11:00
---

Reply to a message in Markdown and click Use Rich Text before typing.
The original message should collapse behind the same three dots as a
reply started in rich text. Keep forwards and inline quotes visible.

Reproduced at 7318b42af in hidden Electron with two synthetic profiles.
The switched reply showed a 63 px blockquote and no quote control.
The direct rich text reply showed a 0 px blockquote and one control.

ComposerView initializes both quote flags at mount (composer-view.tsx
lines 108-110). Switching formats leaves both false (lines 206-217).
Cover a quoted reply in the unit and Playwright format-switch tests.
The existing cases use an empty draft (draft-editing-session-spec.ts
lines 474-481) and new mail (compose-markdown.spec.ts lines 34-48).
