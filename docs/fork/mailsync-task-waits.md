# Interrupted sync tasks

When an account's Mailsync process closes, Mailspring checks SQLite for tasks sent to that process whose local acknowledgement never arrived. The check uses both the account and the task ID. Other accounts and tasks sent to a replacement process keep their own waits.

A task whose row reached the remote or terminal phase returns that persisted row to the caller. A remote task stays with Mailsync, which resumes it when the account syncs again. If the row is missing, the local wait fails. A row still marked local, a failed lookup or a missing row after process replacement leaves the outcome uncertain. Mailsync saves the initial task and its local changes in separate writes, so a task still marked local may have changed the mailbox.

Mailspring leaves unsaved draft edits in the open composer when a save is interrupted. When changing the From account, it reads back the draft in the selected account before removing the original. A redirect whose outcome is uncertain keeps its staged attachments. Check Sent before trying the redirect again.

Interrupted cross-account moves stop at the failed step. Repeat the same move after checking the source and destination. Mailspring uses the existing transfer checkpoints to verify copies already made. [Cross-account message transfers](move-between-accounts.md)

General tasks are never requeued by this check. Send Later [recovers the latest schedule metadata](scheduled-delivery.md) from the current draft and holds delivery of that draft until the schedule is saved. It uses the saved schedule for other drafts.

The [stopped-engine smoke](../../playwright/tests/send-later-expiry.spec.ts) checks the same process with a committed task whose delta is withheld and an Undo sent while the process is suspended. The test verifies the saved task row, lost wait, restored schedule and zero delivery requests.
