---
title: Settle local task waits when Mailsync loses queued work
parent: 20261223T0115-keep-undo-across-engine-restart
created_at: 2026-12-23T12:14:21+11:00
---

When Mailsync exits before applying a queued task, `TaskQueue.waitForPerformLocal` keeps its resolver until the task ID appears in a database query. The Send Later restart spec drops an unapplied draft save and verifies that the scheduler falls back after 65 seconds. Callers awaiting that task directly can still wait indefinitely.

Trace `app/src/flux/stores/task-queue.ts` and the process-exit events in `app/src/flux/mailsync-bridge.ts`. Distinguish lost work from a write that committed before its acknowledgement arrived, and tell affected callers how to recover. Verify against a stopped synthetic engine that exits with tasks queued on stdin.
