---
title: Reconcile moved messages with changed local IDs
status: backlog
created_at: 2026-12-25T01:09:05+11:00
---

A move can change an original's local ID when the engine has no usable message date and must include the folder and UID in its identity. The marker writer retries against placements attributed to the exact source account and local message ID. It cannot follow a changed ID or a placement discovered after the retry limit.

Investigate durable provider identity or explicit move evidence that could link those copies safely. Any change must preserve account isolation, leave ambiguous matches unmarked, avoid extra mailbox-wide searches, and never resend email.

- [Message ID fallback in Mailsync](https://github.com/Foundry376/Mailspring-Sync/blob/6f54847721ccb28108343489ffc4d2bd736dce63/MailSync/MailUtils.cpp#L807)
- [Action marker limitations](../docs/fork/action-markers.md#limitations)
