---
title: Keep a queued Undo or unschedule when Mailsync restarts before applying it
priority: low
created_at: 2026-12-23T01:15:34+11:00
---

A scheduled draft can still be sent after the user undoes or unschedules it, if Mailsync exits before it applies that change. Found by reading the code; not reproduced against a live engine.

When a schedule expires, `sendIfStillExpired` in `app/internal_packages/send-later/lib/main.ts` waits until Mailsync has applied every task queued for the account, for at most 65 seconds. Mailsync itself waits up to 60 seconds for a locked database (`setBusyTimeout` in `MailStore.cpp`, Mailspring-Sync 6f548477). `TaskProcessor::performLocal` then rethrows the database error and the process aborts. The app starts a new process, but tasks written to the old one's stdin are gone. The saved draft still holds the expired schedule, and the app can't tell that from a schedule nobody changed, so it sends.

Waiting forever is not an option: an unrelated draft save lost in the same way would then hold back a legitimate scheduled send.

This affects every task, not only schedules, so it needs a decision about queuing unapplied tasks again after a restart (`app/src/flux/mailsync-bridge.ts`), or changes in Mailsync.

Covered today by `app/internal_packages/send-later/specs/send-later-expiration-spec.ts` and `playwright/tests/send-later-expiry.spec.ts`: queued Undo, pop-out unschedule and reschedule, repeated events, and a send that still goes out after a lost draft save.
