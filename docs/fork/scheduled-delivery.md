# Scheduled delivery

Mailspring checks the saved draft and the current editing session when Mailsync reports an expired schedule. It waits up to 65 seconds for the last queued task for the account to run locally. When the engine exits, [Mailspring checks SQLite for the task's outcome](mailsync-task-waits.md) and releases that wait. The draft with a pending schedule change stays on hold during recovery.

The workspace keeps the latest pending schedule change for each draft in memory. If Mailsync restarts before applying an Undo, unschedule or reschedule, Mailspring checks the draft in SQLite and sends the replacement process the schedule metadata it still needs to save. The change holds delivery of that draft until Mailsync acknowledges the write. Recovery writes only Send Later metadata. The rest of the draft stays at the last saved version.

The workspace keeps this recovery state through Mailsync restarts within the same app session. Quitting Mailspring before the change is saved discards that state.

## Verification

[The expiration specs](../../app/internal_packages/send-later/specs/send-later-expiration-spec.ts) drop queued schedule changes and check recovery, repeated expiration events and ordinary delivery after a lost draft save. [The Playwright smoke](../../playwright/tests/send-later-expiry.spec.ts) drives the composer and Undo toast. Its native case stops the loopback-only Mailsync process before the Undo click, replaces the process, reads the schedule back from the database and intercepts delivery requests.
