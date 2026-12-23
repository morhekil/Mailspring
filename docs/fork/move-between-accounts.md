# Cross-account message transfers

Open **Move to** from the toolbar or press **V** with the Gmail keymap. Search by folder or label name, including parent folders. Search ignores account names, labels and email addresses. Use the arrow keys and Enter to pick the destination. Each result shows its path. Other accounts show one line with the sidebar label. Hover over that label for the full address. Selecting one account's message in All Inboxes still offers the other accounts' Inbox folders. You can also drag the selected rows onto a folder or label under another account in the sidebar. Hover over the sidebar name to see the same path and account.

The source sync engine fetches the raw message to a private temporary directory. Before APPEND, the destination engine saves a checkpoint for each source message and destination in the local profile. It compares every byte of the destination message with the source. Only a receipt for the whole selection lets the app move the originals to the source account's Trash. A message in an individual row keeps its own ID throughout, even when other messages share its conversation.

If a sync process exits before confirming that it saved a transfer task, Mailspring checks whether the task reached the sync queue in SQLite. If the write is lost or the outcome is uncertain, the transfer stops at that step. Repeat the move to the same destination after checking both folders, including after restarting Mailspring. You can retry the remaining originals if some already reached Trash. Mailspring checks earlier copies and appends the selected messages whose APPEND has yet to start. A retry reads earlier copies back again before moving the originals to Trash.

The destination must serve back the same MIME bytes. Mailspring uses the saved IMAP APPENDUID or, when a reply is lost, a temporary IMAP keyword if the server supports it. Mailspring removes the keyword after verification. If the copy is missing, the server drops the keyword or rewrites the message, or the folder's UIDVALIDITY changes, the originals stay in place. Check both folders before moving any originals yourself. Moves interrupted with an older app version may already have untracked copies in the destination.

The source account needs a Trash folder. Moves cannot start from Drafts, Sent, or Trash.

## Recent destinations

With the search field empty, **Move to** puts up to five eligible recent destinations at the top, newest first. Press **Down Arrow**, then **Enter**, to use the first one. Type to search all eligible destinations by folder or label path. Each destination appears once, and Trash and Spam are available in the regular list.

Mailspring stores this history in the local profile after a move through the picker completes. A failed or cancelled move leaves the history as it was. The picker resolves saved destinations against the current folders, accounts and selection when it opens, so deleted folders and unavailable destinations stay out of the recent list.
