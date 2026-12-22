---
title: Keep composer startup running during LESS cache invalidation
status: in-progress
parent: task_fee9df0a7540
created_at: 2026-12-22T23:39:32+11:00
---

[Stage 3 of the Markdown editor plan](../plans/markdown-inline-editor.md#stage-3--embed-the-approved-build-in-mailspring) exposed an intermittent composer pop-out failure on baseline `9320e3cd6`. The renderer received `EINVAL` while opening the shared LESS cache's `imports.json` for writing. The failure screenshot and retry log are in `/private/tmp/mailspring-markdown-baseline.Dq3hsefx/`.

Reproduce the cache invalidation error in a unit test, preserve genuine write failures, and verify that a reply opens in a separate composer window with a synthetic profile.
