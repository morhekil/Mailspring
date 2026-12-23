---
title: Confirm submission before Send and Archive
parent: 20261223T1310-surface-interrupted-immediate-send
created_at: 2026-12-23T13:24:00+11:00
---

The Send and Archive extension queues a send and independently queues archiving (`app/internal_packages/send-and-archive/lib/send-and-archive-extension.ts:20` at `18408ed40`). Its test covers an archive lookup failure after queueing the send (`app/spec/stores/draft-store-send-pending-attachments-spec.ts:220`). Exercise a confirmed lost send and a send whose submission is uncertain. Keep the draft and files available, clear the sending indicator, and archive only after Mailsync confirms that it saved the send task.
