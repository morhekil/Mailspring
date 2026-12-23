---
title: Restore type checking for the cross-account move changes
parent: 20261223T1113-move-mail-between-accounts
created_at: 2026-12-23T11:49:00+11:00
---

`npm run typecheck` in the recent-destinations worktree found two issues in the cross-account picker base at `c5cc5f792`. `app/src/components/outline-view.tsx` declares `title` on both lines 11 and 17. The spy type in `app/spec/services/move-between-accounts-spec.ts:48` lacks `andThrow`, which the Jasmine runtime supports.

Keep the visible tooltips and the test's guard against expanding a selected message to its whole conversation. Run `npm run typecheck` and the transfer specs after repair.
