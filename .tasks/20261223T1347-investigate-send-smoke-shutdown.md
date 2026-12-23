---
title: Investigate Electron shutdown after interrupted send smokes
status: backlog
parent: 20261223T1310-surface-interrupted-immediate-send
created_at: 2026-12-23T13:47:54+11:00
---

With Electron 45.6.1 and source revision `4d4088b8d`, two background Playwright cases reached their test deadline during cleanup. The cases were the plain Send unconfirmed-submission smoke and the Undo Send smoke that checks one delivery after an archive lookup failure. Both passed their assertions when a scratch copy of the harness stopped Electron after waiting eight seconds for `electronApp.close()`. The two Send and Archive interruption cases completed with ordinary cleanup.

Read `e2e-green.log`, `e2e-rerun-final.log`, and `e2e-uncertain-shutdown-sample.txt` under `/tmp/Mailspring-send-archive-ctx038/`. The original run used Mailsync `4b0662f61`; the bounded rerun used `233eb0ef`. Chromium's DIPS safeguard was active. Reproduce using synthetic profiles with hidden, non-focusable windows and trace which window or unload callback keeps Electron open.
