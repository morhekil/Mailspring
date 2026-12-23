# Individual messages in folders

Folders and labels show one row per message by default. Five replies in Inbox
give you five rows. A reply filed only in Sent stays out of Inbox, but you can
still read it in the conversation. A message in both folders appears once in each.

Rows use the message's own date, sender or recipients, preview and flags. The
newest message comes first. If you enable **Show starred conversations first**,
starred messages come first, then the rest. Both groups sort by message date.
This uses the date stored by Mailspring, which can differ from delivery time.

Click a row or move with the arrow keys. The reading pane opens the conversation,
expands the chosen message, scrolls to it and outlines it. You can scroll away
to read the other replies. Reply and forward shortcuts use the chosen message.

An inline reply opens beneath the message you reply to. When the sending spinner
appears, the reply moves to the newest position in the conversation and stays
there when the sent message replaces the spinner. This is the bottom by default
and the top in descending order. If sending fails, the draft returns to its
place beneath the original message.

Press **Enter** on a row to open the full conversation in a separate window.
The window expands, scrolls to and outlines the message you chose. Pressing
**Enter** on the same row again brings that window forward.

To reuse a sent message, open its **More message actions** menu and choose
**Edit as New**. The composer opens a separate draft with the original sender,
To, Cc and Bcc recipients, subject, body and attachments. If an attachment is
unavailable, Mailspring shows an error before opening the composer. Editing,
sending or discarding the draft leaves the sent message in place.

Marking a row read, starring it or moving it targets that message. A message
can have more than one folder or label. The usual Mailsync rules for flags and
moves across copies of the same message still apply. Search, Unread, Starred
and sidebar counts keep their existing behavior.

Turn on **Preferences > Mail > Reading > Group messages by conversation in folders**
to restore one row per conversation.

Each window starts a read-only SQLite process on its first background query.
The process stays open while the window is idle so the next folder refresh can
reuse it. Reloading or closing the window stops the process and releases its
database handles.

## Verify

Run `npm run test:e2e -- folder-messages.spec.ts` against an isolated synthetic
mailbox. The tests check five Inbox rows and two Sent rows in one six-message
conversation, keyboard navigation, the Enter pop-out, a single-message star
action and switching back to conversation rows.

Run `npm run test:e2e -- edit-sent-as-new.spec.ts` to check the Sent action,
attachment copies, discard and intercepted Send.

Run `MAILSPRING_E2E_BACKGROUND=1 npm run test:e2e -- reply-send-order.spec.ts`
against source to check reply order with a hidden Electron window. The test
holds the intercepted send until it has checked the spinner's position, then
feeds the app a synthetic sent message and completion event.

Run `MAILSPRING_E2E_BACKGROUND=1 npm run test:e2e -- database-query-agent.spec.ts`
to check that a read after idle reuses the query process and both reload and
quit release it.
