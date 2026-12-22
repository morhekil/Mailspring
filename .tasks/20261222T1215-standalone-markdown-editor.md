---
title: Build and evaluate the standalone Markdown editor
status: in-progress
priority: high
created_at: 2026-12-22T12:15:00+11:00
---

Stages 1 and 2 of `plans/markdown-inline-editor.md` (untracked, on Oleg's machine). Everything lives in `markdown-editor/`. Stage 3, embedding the editor in Mailspring, waits for Oleg's explicit approval of an evaluated build.

- [x] Parser and email renderer, with Node tests and a comparison against the current renderer
- [ ] Inline editor, with browser tests for T3, T4, T5, T7, T10 and T11 (all but T10 pass; T10 needs its performance tests committed and a run on a quiet machine)
- [x] Playground, local server and test commands
- [x] Browser tests for T6 (parity with the message viewer) and T9 (platform behaviour)
- [ ] Hands-on evaluation at narrow and wide widths, in light and dark themes
- [ ] Hand over the URL, restart command, build identifier, results and unverified platform checks
