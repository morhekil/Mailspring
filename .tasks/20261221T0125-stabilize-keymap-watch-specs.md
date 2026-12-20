---
title: Stabilize keymap file watcher specs
status: in-progress
parent: 20261220T2205-verify-upstream-baseline
created_at: 2026-12-21T01:25:24+11:00
---

The full Electron suite intermittently fails the existing keymap file replacement and symlink target cases. `app/spec/keymap-manager-spec.ts` sleeps before the first write, then checks the effective bindings for up to 1.5 seconds. A serial run on `a1c6fea3f` reported 4,475 passing and two failures while Electron Packager was also running. The same cases passed in the earlier 4,477-spec run on `aefa89a9`.

Record whether the real watcher is ready before each write and observe the effective binding update. Preserve coverage of consecutive atomic replacements and a change through a symlink. Separate the fix from the fork features and rerun focused and full Electron suites.
