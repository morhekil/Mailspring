---
title: Reap attachment thumbnail workers on quit
parent: 20261223T1026-check-markdown-quote-spacing
created_at: 2026-12-23T11:32:00+11:00
---

In the hidden Electron smoke on `5731f650c`, opening the intercepted sent copy with the same local attachment ID as the draft caused the reader to spawn `qlmanage` for the extensionless fixture `Pasted File`. Both screenshots and the layout measurements completed. Playwright timed out in `electronApplication.close`, and the thumbnail process outlived Electron with its stdout and stderr sockets still open. See `/private/tmp/ms-spacing.yxDIeo/baseline.log` and the attachment thumbnail code in `app/src/quickpreview/index.ts:456–485`.

Exercise quitting while a thumbnail worker is active. Check whether the worker holds Playwright's process pipes open and ensure it is reaped when Mailspring quits. Compare with the separate [composer handoff shutdown task](20261222T2343-investigate-playwright-quit-timeout.md). The spacing test uses a separate Sent attachment ID, which exercises the downloadable attachment card without generating a thumbnail.
