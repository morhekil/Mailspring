---
title: Verify an interrupted send after delivery starts
parent: 20261223T1310-surface-interrupted-immediate-send
created_at: 2026-12-23T13:24:00+11:00
---

At engine pin `4b0662f61`, `MailSync/TaskProcessor.cpp:2646` saves `_performRemoteRan` before delivery and returns immediately if a replacement process sees the marker. The normal return reaches the generic complete status at line 1002. The app treats complete send tasks without an error as delivery successes (`app/src/flux/mailsync-bridge.ts:607` at `18408ed40`), which removes local files owned by the draft.

Reproduce an engine exit after this marker is saved, both before and after a loopback SMTP server accepts the message. Read back the terminal task, the persisted draft and attachment, and the mailbox. Ensure the engine never retries SMTP, and distinguish uncertain delivery before removing draft files or reporting success. The immediate Send submission smoke stops the child before this remote phase.
