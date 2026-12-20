---
title: Verify the upstream baseline
status: in-progress
parent: 20261220T2205-mailmate-workflows
created_at: 2026-12-20T22:05:41+11:00
---

## Steps

1. Check the official stable release and its tag. Use the tag's own toolchain and lockfile. Keep the upstream remote pointing at Foundry376 and the personal remote pointing at the fork once it exists. Branch the implementation from the upstream tag and bring this task plan along separately if needed.
2. Follow [CLAUDE.md](../CLAUDE.md) and the tag's [macOS build workflow](../.github/workflows/build-macos.yaml) for setup. The planning checkout uses Node 24 and `npm ci` in CI. Leave the native submodule uninitialized so postinstall downloads the binary pinned by the tag. Record the resolved Mailsync SHA. See [Mailsync setup](../CONTRIBUTING.md#the-mailsync-binary) and [postinstall](../scripts/postinstall.js).
3. Run lint, types, the existing suite, and the thread-list and compose Playwright specs. Use the tag's documented commands. On the planning checkout the focused Jasmine invocation is `npm test -- --spec-file-pattern='pattern'` and Playwright runs through `npm run test:e2e`.
4. Launch with `npm start -- --config-dir-path <absolute-test-profile>`. Confirm the active profile before adding a designated test account. Verify folder sync, star and unstar, draft close and reopen, and delivery to an inbox you can inspect. Note the transport exercised.
5. Run `npm run build` using the tag's personal/local signing options. Launch the executable inside the resulting .app with an explicit isolated profile. Verify the executable path, profile, Mailsync startup, credential retrieval after relaunch, folder sync and delivery. Record the build and launch commands, signing method and artifact path for [packaging](20261220T2205-package-and-replay-fork.md). Keep the stock app away from the daily profile.
6. Prepare a reproducible large synthetic mailbox for [starred-first comparisons](20261220T2205-keep-starred-conversations-first.md). Record the seed or fixture revision, thread and star counts, category overlap, window size and machine. Capture generated SQL, SQLite query plans and elapsed time from folder selection to populated rows and from scrolling to the next populated window. Separate cold and warm runs. Use repeated runs to measure normal variation and record a numeric regression budget before implementing the sort.

## Commands on the planning checkout

Check these against the selected tag's [scripts](../package.json). Use the read-only lint command to keep the baseline clean.

```sh
npm ci
npm run lint:check
npm run typecheck
npm test
npm run test:e2e -- thread-list.spec.ts compose.spec.ts
npm run build
```

## Acceptance

- Record the macOS version and architecture, node version, upstream tag and commit, pinned Mailsync commit, and exact commands.
- Both stock builds pass the profile, sync and delivery checks. Record the received message and Sent copy evidence without recording private contents. Retain the working stock artifact, timing results and regression budget.
- Record full-suite results and reproduce any failures on the clean tag. Resolve reproducible broken tests before stacking feature work, keeping unrelated fixes in separate commits.
