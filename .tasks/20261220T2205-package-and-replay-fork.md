---
title: Package the fork and rehearse upgrades
status: in-progress
parent: 20261220T2205-mailmate-workflows
created_at: 2026-12-20T22:05:41+11:00
---

## Personal macOS build

1. Start from the [verified stock build procedure](20261220T2205-verify-upstream-baseline.md). Use the tag's [packaging scripts](../app/build/build.js). Keep personal packaging and update settings in one independent commit. Disable the [official auto-update feed](../app/src/browser/autoupdate-manager.ts) for the personal build. Keep upstream's published sync-engine pin and use local signing or personal credentials as required by the target Mac. The [official workflow](../.github/workflows/build-macos.yaml) uses upstream signing and S3 credentials.
2. Verify the packaged app starts, uses the intended profile, retrieves saved credentials after relaunch, launches Mailsync, and sends through the test account. Re-run both feature smoke tests against the packaged build. Confirm automatic and manual update routes cannot install an upstream build over the fork.
3. Verify the launch target. The [Playwright helper](../playwright/helpers.ts#L187) normally starts Electron with the source tree and `--dev`. For packaged checks, point Playwright at the executable inside the .app with an isolated config directory and omit the source root and `--dev`. Record the running executable and profile paths. If packaging prevents automation, run the same scenarios manually in the artifact and record which checks were manual.
4. Retain the verified artifact and tag its exact commit. Before promoting the build for daily use, make a restorable profile backup and record the previous artifact path. Rehearse restoring a test profile with the previous build so rollback accounts for possible upstream state migrations.

## Repeat for each stable upstream release

1. Fetch upstream tags and verify the desired stable release. Start a new personal branch from the previous personal release or its immutable tag. Keep the upstream mirror and old personal release refs available.
2. Replay only the personal commits with `git rebase --onto NEW_UPSTREAM_TAG OLD_UPSTREAM_TAG` on the new branch. Review `git range-diff OLD_UPSTREAM_TAG..OLD_PERSONAL_REF NEW_UPSTREAM_TAG..HEAD`. If upstream adopted a feature, confirm equivalent behavior and drop the superseded patch. Resolve conflicts within the affected patch and rerun its focused checks.
3. Install with the new tag's lockfile and pinned sync binary. Run lint, typecheck, the suite, and the folder and compose smoke tests. Build and validate the macOS artifact on an isolated profile before promotion.
4. Record upstream tag, personal SHA, patches carried or dropped, test outcomes, artifact path, and rollback path. Keep upstream auto-updates disabled after replay. The runbook and exact commands are the maintenance deliverable.

## Independent replay rehearsal

From the same clean target tag, apply only the starred-first commits on one disposable branch and only the Markdown commits on another. Include any documented baseline fixes common to both. Build each and run its focused tests and smoke scenarios. Confirm neither feature requires the other. Then verify the combined release with the packaging patch. Record the target, commit ranges, conflicts and outcomes for all three cases.

## Acceptance

- A personal app artifact launches, syncs, and sends with both features exercised. The previous verified artifact and profile backup are usable for rollback.
- Rehearse replay on a disposable branch using a different available upstream base if a new stable tag has not shipped. Record the target and distinguish this rehearsal from a verified upgrade to a new release.
