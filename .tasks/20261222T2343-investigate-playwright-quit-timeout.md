---
title: Investigate Playwright shutdown timeout after a composer handoff
status: backlog
parent: task_fee9df0a7540
created_at: 2026-12-22T23:43:43+11:00
---

On the Stage 3 LESS cache fix applied to baseline `9320e3cd6`, a repeated run of `playwright/tests/compose-markdown-handoff.spec.ts` opened the detached composer and passed the handoff assertions through line 95. The test then reached its 60-second timeout while awaiting `electronApp.close()` at `playwright/helpers.ts:171`. During the close, the dialog dismissal at `playwright/helpers.ts:162` returned `No dialog is showing`.

Read `smoke-results/compose-markdown-handoff-r-20398-ut-overwriting-unsaved-text-repeat1/trace.zip` under `/private/tmp/mailspring-stage3-less-cache-evidence/`. Reproduce shutdown from the same synthetic profile setup and identify what prevents Electron from quitting before changing the harness.
