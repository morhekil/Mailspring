---
title: Investigate missing macOS keymap file notifications
status: backlog
parent: 20261220T2205-verify-upstream-baseline
created_at: 2026-12-21T01:29:52+11:00
---

The macOS directory watcher can miss an atomic replacement or a symlink target edit. In the desktop session, a standalone Node 24.16.0 probe completed 37 of 48 synthetic cases with the stock watcher and timing. A second run received a probe-file notification from the same watcher, then received no notification for the next keymap replacement within the observation window. Both runs used fresh temporary directories and recorded native events before applying the application's filename filter.

Reproduce in Electron and determine whether the issue affects ordinary edits to a long-lived profile. Verify both consecutive atomic saves and symlink target edits before changing the watcher.

[Local native probe and logs](/Users/Saruman/Projects/Mailspring-release-evidence/2.0.2/keymap-watch)
