---
title: Surface interrupted immediate sends
status: backlog
parent: 20261223T1253-gate-sync-task-startup
created_at: 2026-12-23T13:10:48+11:00
---

The default Send action queues `SendDraftTask` without waiting for its local result (`app/src/flux/stores/send-actions-store.ts:18–24` at `ac7c0cd94`). `DraftStore` sets its in-memory sending flag and closes the composer after the action returns (`app/src/flux/stores/draft-store.ts:678–690`). The delivery success and failure handlers reset that flag. Neither subscribes to the bridge's local submission result when the task never reaches the database.

Reproduce immediate Send on a synthetic draft whose engine closes before saving the task. Verify the draft, the sending indicator and the delivery result. Cover a submitted send with an uncertain outcome separately. Keep the draft and its attachments available, and require users to verify uncertain delivery before another attempt. Keep automatic send retries out of this path.
