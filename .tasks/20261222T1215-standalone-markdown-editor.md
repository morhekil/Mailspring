---
title: Build and evaluate the standalone Markdown editor
status: in-progress
priority: high
created_at: 2026-12-22T12:15:00+11:00
---

Stages 1 and 2 of `plans/markdown-inline-editor.md` (untracked, on Oleg's machine). Everything lives in `markdown-editor/`. Stage 3, embedding the editor in Mailspring, waits for Oleg's explicit approval of an evaluated build.

- [x] Parser and email renderer, with Node tests and a comparison against the current renderer
- [x] Inline editor, with browser tests for T3, T4, T5, T7, T10 and T11
- [x] Playground, local server and test commands
- [x] Browser tests for T6 (parity with the message viewer) and T9 (platform behaviour)
- [ ] Hands-on evaluation at narrow and wide widths, in light and dark themes
- [x] Hand over the URL, restart command, build identifier, results and unverified platform checks

## Candidate d34fcec51

Open <http://127.0.0.1:4173>. To restart it, run `cd markdown-editor && npm start`.

- 269 browser tests, 273 Node tests, the type check and lint pass.
- Performance in the 150 KB draft, at the 95th percentile: a cursor move takes 4.9 ms with layout (target 8 ms). Typing takes 33 to 37 ms at the start of the draft and less elsewhere (target 50 ms), in eight runs without other tests.
- With other test suites running, typing at the start went over 50 ms in 3 of 10 runs. One stall of 1.6 s appeared at a load average of about 140. Its cause is not known, and it did not come back.
- Not checked: a real input method, the spelling menu, VoiceOver, forced colours outside Chromium's emulation, and Mailspring's own message font.
