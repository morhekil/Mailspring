---
title: Keep Electron test crash reports in the synthetic profile
parent: 20261223T1113-order-replies-during-send
created_at: 2026-12-23T11:39:00+11:00
---

On macOS with Electron 45.6.1, the reply-order Playwright test used a temporary
`--config-dir-path` for mailbox data. The Crashpad process still
started with `--database=~/Library/Application Support/Mailspring/Crashpad`.
`app/src/browser/main.js:66` sets the user data path, and
`app/src/error-logger.js:162` starts crash reporting with uploads enabled.

Check that crash dumps from source test launches go under their temporary
profile and remain local. During reply-order verification, a test preload that
set Electron's `crashDumps` path before startup and disabled uploads produced
the expected Crashpad process arguments.
