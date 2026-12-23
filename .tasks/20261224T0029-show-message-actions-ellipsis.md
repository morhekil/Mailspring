---
title: Restore the message actions ellipsis
status: backlog
created_at: 2026-12-24T00:29:38+11:00
---

The expanded message header shows Reply and its dropdown, but the adjacent More message actions button is blank. This hides the entry point for Redirect and the other message actions. Follow-up to the completed Redirect feature in `e66ab8629`.

`MessageControls` renders the ellipsis with `RetinaImg.Mode.ContentIsMask`. The image needs a background color to paint through the mask. The `.message-actions-ellipsis` rule supplies layout only. Upstream 2.0.2 has the same button and styling.

In a hidden Electron window with a synthetic Inbox, the screenshots of the button with and without its image were pixel-identical. The Redirect unit test invokes the delivery store directly. The Redirect smoke test uses Enter on the accessible button and screenshots the dialog after it opens, so it passes even when the button paints no icon.

Verify that the ellipsis is visible in light and dark themes, opens the existing menu on click, and still works with the keyboard.
