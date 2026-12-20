---
title: Bring MailMate workflows to Mailspring
created_at: 2026-12-20T22:05:41+11:00
---

## Outcome

A personal macOS build of Mailspring keeps starred conversations at the top of normal folders and lets the user write, preview, reopen, and send email from Markdown. Both features can be replayed independently onto future upstream releases.

The sorting unit is a Mailspring conversation, using its existing star state. The Markdown editor preserves the author's exact source in the fork and sends rendered HTML through the stock Mailsync engine. Exact MailMate wire-format parity, where the original Markdown is also the plain-text MIME alternative, is a separate scope decision.

## Work in order

1. [Verify the upstream baseline](20261220T2205-verify-upstream-baseline.md). Establish a reproducible macOS build and an isolated test account before comparing changes.
2. [Keep starred conversations first](20261220T2205-keep-starred-conversations-first.md). Land the folder-ordering change with its tests and docs.
3. [Add Markdown compose](20261220T2205-add-markdown-compose.md). Prove draft persistence first, then implement editing, preview, and delivery.
4. [Package and rehearse upgrades](20261220T2205-package-and-replay-fork.md). Keep packaging and updater changes in their own commit. Ship an installable build and verify the replay procedure.

## Working rules

- The checkout used for planning was `caf446392` on upstream `master`. The stable tag to build on must be verified when implementation starts. The local `2.0.2` tag is available for baseline work and examples.
- Keep each feature's tests, fixtures, and user documentation in its own patch. Keep the patch stack on a release branch and leave the upstream mirror branch available for comparison.
- For each behavior change, run the smallest relevant test against the unmodified behavior and capture the failure. Make it pass, refactor if needed, then run focused tests and the matching smoke test. Use the actual test files and coverage to explain any reproduced bug. Reproduce baseline failures on the clean tag and fix reproducible failures in separate commits.
- Use a test account for live sync and delivery checks. Keep live message bodies and credentials out of fixtures, logs, and task notes.
- Record the upstream tag, candidate SHA, checks run, and failures or unverified provider paths before calling the work complete.
