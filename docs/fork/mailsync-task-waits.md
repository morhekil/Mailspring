# Interrupted sync tasks

While a spawned Mailsync process is starting, Mailspring holds its commands in memory. It writes the account and identity first, then submits the held commands in order. This handshake uses the local process pipe, so it can finish while the mail server is unreachable. Mailsync saves the local phase of a task and can resume saved remote work after reconnecting.

If the process closes during the handshake, Mailspring discards its held commands and reports `task-lost` to their local and remote waits. A replacement process gets its own commands. Tasks submitted to a previous process follow the SQLite readback below, including send tasks whose outcome may be uncertain.

When an account's Mailsync process closes, Mailspring checks SQLite for tasks sent to that process whose local acknowledgement never arrived. The check uses both the account and the task ID. Other accounts and tasks sent to a replacement process keep their own waits.

A task whose row reached the remote or terminal phase returns that persisted row to the caller. A remote task stays with Mailsync, which resumes it when the account syncs again. If the row is missing, the local wait fails. A row still marked local, a failed lookup or a missing row after process replacement leaves the outcome uncertain. Mailsync saves the initial task and its local changes in separate writes, so a task still marked local may have changed the mailbox.

Remote waits also receive the result of this check. On exit, Mailspring checks for terminal rows for all outstanding remote waits on that account, including tasks whose local acknowledgement arrived. A saved remote task keeps its wait through reconnection. A completed or cancelled row settles it, and a lost or uncertain submission returns an error. An MCP folder or label request can return `pending` after its response deadline while the original task remains queued.

Email export checks the task result and the output file before opening or attaching it. In a batch, each export keeps its own staging directory until its task settles. An uncertain export or transfer keeps its temporary files for any work that can still resume.

Mailspring leaves unsaved draft edits in the open composer when a save is interrupted. When changing the From account, it reads back the draft in the selected account before removing the original. A queued redirect keeps the original message file until the task finishes. If delivery is uncertain, check with the recipient before trying again.

With Undo Send off, **Send** waits for Mailsync to confirm that it saved the send task before closing a pop-out. If submission is lost or unconfirmed, Mailspring clears the sending indicator and leaves the draft and its attachments available. A lost submission can be sent again from the draft. Check Sent before trying again after an unconfirmed submission. Mailspring never creates a second send task automatically.

Mailsync saves a marker before starting remote delivery. If it restarts before saving confirmation, it completes the original task with `send-delivery-uncertain` and skips the SMTP or Graph submission. Mailspring restores the draft and keeps its attachments available. Check Sent before retrying. A server can accept delivery before a Sent copy exists. Mailsync saves confirmation in the same SQLite transaction that removes the local draft. A restarted task can report success once that transaction has committed.

**Send and Archive** uses the same submission check. Mailspring queues archiving only after Mailsync confirms that it saved the send task. If preparing the archive fails after confirmation, Mailspring reports the archive error and the original send continues.

Interrupted cross-account moves stop at the failed step. Repeat the same move after checking the source and destination. Mailspring uses the existing transfer checkpoints to verify copies already made. [Cross-account message transfers](move-between-accounts.md)

General tasks are never requeued by this check. Send Later [recovers the latest schedule metadata](scheduled-delivery.md) from the current draft and holds delivery of that draft until the schedule is saved. It uses the saved schedule for other drafts.

The [stopped-engine smoke](../../playwright/tests/send-later-expiry.spec.ts) checks a committed task whose delta is withheld, plus an Undo and an email export sent while the process is suspended. It verifies the saved task row, lost local and remote waits, restored schedule and zero delivery requests. The [bridge spec](../../app/spec/mailsync-bridge-spec.ts) covers a persisted remote wait through reconnect and completion, and a terminal cancellation.

The [startup smoke](../../playwright/tests/mailsync-startup.spec.ts) holds the newly spawned engine's first output. It queues two exports before the handshake and one after it. With the synthetic server unreachable, it checks stdin order and confirms after process closure that all three remote tasks are saved and their remote waits are pending. A second run terminates the child before the handshake and verifies zero stdin writes, lost waits and the absence of task rows and export files. The [process spec](../../app/spec/mailsync-process-spec.ts) covers queue and cancel order. The bridge spec checks that an unsent draft is not replayed on a replacement process.

On macOS 26.6.2 with Electron 45.6.1 and Mailsync `4b0662f61`, the `ac7c0cd94` baseline wrote both early commands ahead of the account and identity and saved no rows. With the gate, the successful startup saved all three remote tasks after one write each. Closing before the handshake produced zero writes and settled both waits for each task as lost.

The [immediate Send smoke](../../playwright/tests/immediate-send-interruption.spec.ts) closes one child before the handshake and replaces another after Send reaches its stdin. In both cases it checks the feedback, the sending indicator, the open composer, the saved draft and the attachment bytes. The loopback server receives no mail after either interruption. An explicit second click after the confirmed loss delivers one message with the attachment and a matching Sent copy.

The same smoke exercises **Send and Archive** on a reply to a loopback message. Both interruptions leave the original in Inbox and queue no archive. Retrying the confirmed loss delivers the reply once and moves the original to Archive.

The remote cases stop the child after the delivery marker is durable. The first stops before SMTP accepts the message. The second stops after SMTP confirms acceptance and files its Sent copy, while the engine looks up that copy over IMAP. Both read back the original terminal task, the restored composer, the draft and the attachment bytes. The first leaves the SMTP queue and Sent empty. The second leaves exactly one message in each, with the original attachment bytes.

All six cases passed with Electron 45.6.1 and Mailsync `233eb0ef` on macOS 26.6.2. Each run reached ordinary process exit with status zero. The plain unconfirmed Send and Undo Send archive-error cases also passed three fresh-profile repetitions each. See the [Playwright shutdown checks](../../playwright/TESTING-GUIDE.md#shutdown-on-macos).

Run this smoke with Python 3, the pinned engine and ICU data, and the engine checkout's `mailsync/test/fakeimap` fixture. A Release engine requires `mailspring` in its executable path. Use a separate output directory and a background Electron launch.

```sh
scratch=$(mktemp -d)
MAILSPRING_E2E_BACKGROUND=1 npm run test:e2e -- immediate-send-interruption.spec.ts --output "$scratch/results"
```
