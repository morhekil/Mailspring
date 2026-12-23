---
title: Fix the Playwright TypeScript check
status: backlog
parent: task_0bde287be6ea
created_at: 2026-12-23T12:12:09+11:00
---

`node_modules/.bin/tsc -p playwright/tsconfig.json --noEmit` reports 167 errors at
`c41250188`. The quit-timeout change produces the same diagnostics after
normalizing paths. The application `npm run typecheck` passes.

The first errors are possibly undefined folder lookups in
`playwright/fixtures/synthetic-mailbox.ts` and implicit `any` and nullability in
`playwright/markdown-helpers.ts`. Fix the Playwright diagnostics and keep the
existing smoke scenarios covered.
