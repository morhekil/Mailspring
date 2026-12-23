---
title: Resume interrupted cross-account moves without duplicate copies
parent: 20261223T1113-move-mail-between-accounts
created_at: 2026-12-23T11:40:12+11:00
---

Cross-account moves verify the destination before moving originals to Trash. If the app closes after APPEND, or the server drops the response after accepting it, the source is safe and the destination may already hold a copy. The app asks users to check the destination before retrying.

Persist enough transfer state to reconcile destination copies across an app or sync-engine restart. Test a lost APPEND reply, a partially copied selection, and an interruption after verification. Keep the source until the destination readback confirms the complete message.
