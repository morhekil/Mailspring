---
title: Verify the upstream baseline
parent: 20261220T2205-mailmate-workflows
created_at: 2026-12-20T22:05:41+11:00
---

## Steps

1. Check the official stable release and its tag. Use the tag's own toolchain and lockfile. Keep the upstream remote pointing at Foundry376 and the personal remote pointing at the fork once it exists. Branch the implementation from the upstream tag and bring this task plan along separately if needed.
2. Follow [CLAUDE.md](../CLAUDE.md) and the tag's [macOS build workflow](../.github/workflows/build-macos.yaml) for setup. The planning checkout uses Node 24 and `npm ci` in CI. Leave the native submodule uninitialized so postinstall downloads the binary pinned by the tag. Record the resolved Mailsync SHA. See [Mailsync setup](../CONTRIBUTING.md#the-mailsync-binary) and [postinstall](../scripts/postinstall.js).
3. Run lint, types, the existing suite, and the thread-list and compose Playwright specs. Use the tag's documented commands. On the planning checkout the focused Jasmine invocation is `npm test -- --spec-file-pattern='pattern'` and Playwright runs through `npm run test:e2e`.
4. Launch in a separate profile with `npm start` or `--config-dir-path`. With a designated test account, verify folder sync, star and unstar, draft close and reopen, and delivery to an inbox you can inspect. Note the transport exercised. Retain the baseline timings for opening a large folder using a repeatable mailbox fixture.

## Acceptance

- Record the macOS version and architecture, node version, upstream tag and commit, pinned Mailsync commit, and exact commands.
- The stock build launches with an isolated profile, syncs a folder, restores a draft, and sends a message. Record the received message and Sent copy evidence without recording private contents.
- Record full-suite results and reproduce any failures on the clean tag. Resolve reproducible broken tests before stacking feature work, keeping unrelated fixes in separate commits.
