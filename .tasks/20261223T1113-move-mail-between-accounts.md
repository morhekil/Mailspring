---
title: Move messages between accounts
priority: high
created_at: 2026-12-23T11:13:55+11:00
---

Move selected messages to a folder or label in another mail account by dragging them onto a sidebar destination or choosing **Move to**. Move only the selected messages in the individual-message view, including when the conversation contains other messages.

Start with the existing [Move to picker](../app/internal_packages/category-picker/lib/move-picker-popover.tsx) and [sidebar drop targets](../app/internal_packages/account-sidebar/lib/sidebar-item.ts). At `244e9da3b`, the picker subscribes to one account and filters on the category display name. The sidebar asks the destination whether it accepts messages from the source accounts.

Prototype a single searchable list across accounts. Match folder and label names, parent paths, and account names. Show each destination's account and parent path so identical names are easy to tell apart. Keep the search focused on open, support arrow keys, Enter, and Escape, and show the same account and folder identity for sidebar drop targets. Confirm that long paths remain distinguishable in a narrow picker. Pair the empty-search view with [recent move destinations](20261223T1113-recent-move-destinations.md).

MailMate documents a keyboard shortcut and filtering for its mailbox chooser. Apple Mail offers both sidebar drag and drop and a toolbar move picker. Thunderbird's Quick Folder Move add-on uses recent folders when the search is empty. [MailMate manual](https://manual.mailmate-app.com/organize), [Apple Mail guide](https://support.apple.com/guide/mail/move-or-copy-emails-mlhlp1000/mac), [Thunderbird Quick Folder Move](https://services.addons.thunderbird.net/En-us/thunderbird/addon/quick-folder-move/).

Try both entry points with several accounts, deeply nested folders and labels, and duplicate folder names. Verify the move in both accounts after sync. Confirm the destination has the complete message, including attachments, before removing the source copy. If the transfer fails, keep the source message and show where the move failed.
