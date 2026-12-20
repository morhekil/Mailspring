---
title: Bring MailMate workflows to Mailspring
status: in-progress
created_at: 2026-12-20T22:05:41+11:00
---

## Outcome

A personal macOS build of Mailspring keeps starred conversations at the top of normal folders and lets the user write, preview, reopen, and send email from Markdown. Both features can be replayed independently onto future upstream releases.

The sorting unit is a Mailspring conversation, using its existing star state. The Markdown editor preserves the author's exact source in the fork and sends rendered HTML through the stock Mailsync engine. Exact MailMate wire-format parity, where the original Markdown is also the plain-text MIME alternative, is a separate scope decision.

## Work in order

1. [Verify the upstream baseline](20261220T2205-verify-upstream-baseline.md). Launch both development and packaged builds with an isolated test profile. Establish folder timings and verify delivery before changing behavior.
2. [Keep starred conversations first](20261220T2205-keep-starred-conversations-first.md). Land the folder-ordering change with its tests and docs.
3. [Add Markdown compose](20261220T2205-add-markdown-compose.md). Prove exact source recovery and privacy on one installation before building the editor. Then verify preview, immediate delivery and scheduled delivery.
4. [Package and rehearse upgrades](20261220T2205-package-and-replay-fork.md). Keep packaging and updater changes in their own commit. Verify each feature independently and both together on a different upstream base.

## Scope

The author edits a draft on one Mac in one fork profile. Unsent drafts stay in the local profile. Editable Markdown survives ordinary sync and restarts on that Mac. Recipients and other clients see ordinary HTML after delivery. On reopen, use Markdown only when it matches the saved HTML revision. Otherwise open the current HTML unchanged. Editing across clients, transferring source across installations, merging versions and recovery UI are outside this release.

Keep the pinned stock Mailsync binary. If either feature appears to require an engine fork, document the failed proof and revisit that feature's scope before proceeding with it. The other feature can ship independently.

## Working rules

- The checkout used for planning was `caf446392` on upstream `master`. The stable tag to build on must be verified when implementation starts. The local `2.0.2` tag is available for baseline work and examples.
- Keep each feature's tests, fixtures, and user documentation in its own patch. Keep the patch stack on a release branch and leave the upstream mirror branch available for comparison.
- For each behavior change, run the smallest relevant test against the unmodified behavior and capture the failure. Make it pass, refactor if needed, then run focused tests and the matching smoke test. Use the actual test files and coverage to explain any reproduced bug. Reproduce baseline failures on the clean tag and fix reproducible failures in separate commits.
- Use a test account for live sync and delivery checks. Keep live message bodies and credentials out of fixtures, logs, and task notes.
- Record the upstream tag, candidate SHA, checks run, and failures or unverified provider paths before calling the work complete.
