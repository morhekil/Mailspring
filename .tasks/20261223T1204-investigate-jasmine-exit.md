---
title: Investigate full Jasmine runner exit after results
status: backlog
parent: 20261223T0036-early-reply-keeps-tracking-pixels
created_at: 2026-12-23T12:04:49+11:00
---

On macOS with source Electron 45.6.1, the full Jasmine suite on the
`f493ad976` change printed **4567 passing** twice and left the main
Electron process running. The second run used a fresh profile and ran
serially. The 115-spec focused run and both source Playwright smokes
exited successfully.

The [verification report](/private/tmp/ms-early-pixels.tK1pmB/report.md)
links the runner logs and native samples. Compare the full-suite exit
on `438ce7ac0` with identical isolation. Trace
`app/spec/spec-runner/terminal-reporter.ts` through `AppEnv.exit` and
verify the process status after the reporter finishes. See the separate
[composer-handoff shutdown task](20261222T2343-investigate-playwright-quit-timeout.md).
