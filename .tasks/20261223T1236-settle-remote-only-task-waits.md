---
title: Settle remote-only waits after interrupted sync tasks
status: backlog
parent: 20261223T1214-settle-lost-mailsync-task-waits
created_at: 2026-12-23T12:36:44+11:00
---

`waitForPerformRemote` in `app/src/flux/stores/task-queue.ts` only settles when its Task query sees a terminal row. Callers such as message export, the label picker and folder creation register this wait without a local acknowledgement. If an engine exits before writing the task, these callers can wait indefinitely. A committed remote task can also remain pending while the account needs reconnection.

Preserve the original task and temporary files while an existing remote operation can still resume. Test local loss, reconnection, eventual completion and terminal cancellation before deciding which cases can return an error to the caller.
