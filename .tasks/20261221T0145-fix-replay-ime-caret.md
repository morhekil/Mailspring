---
title: Preserve the IME caret in the combined replay
status: in-progress
parent: 20261220T2205-package-and-replay-fork
created_at: 2026-12-21T01:45:53+11:00
---

The exact combined package `545998a2e` on upstream `caf446392` commits `ok 你好` but leaves the caret after `ok ` in the upstream slow-IME Playwright case. The failed assertion is `compose.spec.ts:288`. The same package passes the case in a fresh profile. In the uninterrupted ten-case compose prefix, clean upstream package `19dcf478a` passed all ten, and combined failed the caret assertion again.

Compare the same prefix and capture the native and Slate selections around the commit. Preserve the existing caret assertion and the Markdown fallback guarantees. See [replay evidence](../docs/fork/replay-rehearsal.md) and the trace at `/Users/Saruman/Projects/Mailspring-release-evidence/rehearsal-caf446392/verification/combined-ime-prefix-trace.zip`.
