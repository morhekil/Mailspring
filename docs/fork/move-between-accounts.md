# Cross-account message transfers

Open **Move to** from the toolbar or press **V** with the Gmail keymap. Search by the account name, address, or any part of the folder or label path. Use the arrow keys and Enter to pick the destination. Each result shows its path and account. Selecting one account's message in All Inboxes still offers the other accounts' Inbox folders. You can also drag the selected rows onto a folder or label under another account in the sidebar. Hover over the sidebar name to see the same path and account.

The source sync engine fetches the raw message to a private temporary directory. The destination engine appends the complete MIME message, fetches the resulting UID and compares every byte with the source. Only a receipt for the whole selection lets the app move the originals to the source account's Trash. A message in an individual row keeps its own ID throughout, even when other messages share its conversation.

The two servers cannot commit a move together. If staging, appending or readback fails, the app leaves the originals in place. The destination may already have some copies, so check the folder before trying again. If source cleanup fails after destination verification, check the original account. Closing the app before it queues source cleanup leaves the original in place.

The destination must return an IMAP APPENDUID and serve back the same MIME bytes. If the server rewrites the message, verification fails with the source intact. The source account needs a Trash folder, and moves cannot start from Drafts, Sent, or Trash.

## Recent destinations

With the search field empty, **Move to** puts up to five eligible recent destinations at the top, newest first. Press **Down Arrow**, then **Enter**, to use the first one. Type to search all eligible destinations by account and folder or label path. Each destination appears once, and Trash and Spam are available in the regular list.

Mailspring stores this history in the local profile after a move through the picker completes. A failed or cancelled move leaves the history as it was. The picker resolves saved destinations against the current folders, accounts and selection when it opens, so deleted folders and unavailable destinations stay out of the recent list.
