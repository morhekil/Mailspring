# Replay rehearsal on post-2.0.2 upstream

Rehearsed on `caf446392911ceeee4596eafa66817d960b43564`, nine commits after stable `2.0.2` (`17058b9f4`). The target is unreleased. Each replay branch started from that same upstream commit. The stable application source stack ends at `a1c6fea3f`, with test-only readiness patch `b2ec9dbe4` applied for smoke verification.

| Replay | Branch | Built commit |
| --- | --- | --- |
| Starred-first | `rehearsal/starred-caf446392` | `07306e88b39d8aca00516e224b36608bc18bd8cf` |
| Markdown | `rehearsal/markdown-caf446392` | `8216ac7d17dd1f2731d7f717e90127b0b666f40c` |
| Both features and updater patch | `rehearsal/combined-caf446392` | `545998a2e61426e8c1420da1c1c1dbc27f2bed8e` |

## Patch selection

- Shared test prerequisites are `ad4e3cac2` for seeded mailboxes, `c44e46c48` for the CC/BCC selector, and `251ee63be` for the prepared-profile launcher. In the tested historical replay, the equivalent launcher is `697868103` on Markdown-only and part of the starred focus patch on the starred and combined branches.
- Starred-first source patches are `fb0dadc9e`, `3f9c68801`, `246e42871`, `fff49017e`, `1be112d09`, `6dbdcedc0`, and `a5acea80c`. The original cherry-pick of `6dbdcedc0` reported a modify/delete conflict for the benchmark document. Replaying the pagination record and benchmark documentation first let it apply cleanly. Git also merged the starred instructions into the rewritten upstream README.
- Markdown source patches are `f383bd0d1`, `041b1c5be`, `93d769093`, `c725e0430`, `7788f9f25`, `c765da3ef`, `0ffcde5cf`, `77cef8a3b`, `901ae5790`, `8d5ed3860`, `1432a00c0`, `f0f7f5a16`, `5fcf5e4b1`, `e1d391768`, `23a38a40d`, `70730ec32`, `c975c5e4e`, `aefa89a95`, and `a1c6fea3f`. The prepared-profile launcher lets the From-switch smoke seed both accounts without starred application code. The Playwright tests include `b2ec9dbe4`. The bundle keeps the build commit listed above.
- The combined package uses updater patch `16478b4cb`, replayed from equivalent historical ref `db6776aa6`. The package's launcher retains the prepared-profile argument and selects the packaged executable via `MAILSPRING_E2E_EXECUTABLE`.

Stable 2.0.2 verification covered the date locale patch `98cc52f6c`. The target Jasmine attempts reached database migration but did not report spec results before stopping. The replay retained the target's date code and specs. See the stable release record for its Jasmine results.

## Build and artifacts

Built arm64 with Node 24.16.0, Electron 45.6.1 and the upstream Mailsync pin `6f54847721ccb28108343489ffc4d2bd736dce63`. Reused the verified stock dependencies for the identical base lockfiles and installed the Markdown lock entries for the Markdown worktrees. The packaged engine SHA-256 is `1d2d6d8c40374b4b4fd9ec4825fb06fec1aef96c07ad242a7bf16f92f7fcea53` in all three packages. Each app embeds its replay commit and the archived manifests confirm the two feature payloads build independently.

Used the [local `.icns` build procedure](personal-release.md) with an isolated `TMPDIR` per build. The packaging download could not resolve `github.com`, so the retries used a loopback mirror serving the cached Electron ZIP and checksums shipped with Electron's npm package. The verified ZIP hash is `dc75a922132e76691ab5fbbbd35c57faf0f584752ceb047cdb1cd207b3711eec`. The local bundles launch with linker ad hoc executable signatures. Strict bundle verification reports a missing resource seal. Distribution signing and notarization are outside this rehearsal.

The independent bundles are in `app/dist/Mailspring-darwin-arm64/Mailspring.app` under `/Users/Saruman/orca/workspaces/mailspring-replay-starred` and `/Users/Saruman/orca/workspaces/mailspring-replay-markdown`. The combined bundle is at the same relative path under `/Users/Saruman/orca/workspaces/mailspring-replay-combined`. Its archived ZIP is `/Users/Saruman/Projects/Mailspring-release-evidence/rehearsal-caf446392/Mailspring-caf446392-545998a2e-darwin-arm64.zip`. ZIP SHA-256 is `a369d49be59d808c855274b988eb66cdbc5da64d6046c5bdab9533f555a1dde9`.

## Verification

Verification used Orca's macOS graphical session and fresh synthetic profiles. `MAILSPRING_E2E_EXECUTABLE` selected each packaged binary. The launch smoke checked the executable path, profile path, and absence of `--dev`.

Lint and TypeScript checks passed on all three replay trees. The starred-first package passed all four focused checks, including navigation after moving a thread beyond the current window. The Markdown-only package passed all nine Markdown cases. Combined packaged Playwright passed 52 of 54 cases in a serial sweep. The corrected Tab order and ready-signature case passed.

- The Markdown handoff failed in the sweep because its pop-out could not start. Its error window showed `ENOENT` writing the Less compile cache's `imports.json`. A fresh run of the same test on the same combined package passed all handoff assertions in 9 seconds.
- The IME caret check passed in a fresh combined profile. It failed in the sweep and again after the same six earlier compose tests shared the app and profile. The input inserted `ok 你好`, but the caret stayed after `ok `. The trace identifies the post-commit assertion at `playwright/tests/compose.spec.ts:288`. The clean upstream control passed all ten tests of the same prefix in one profile. The combined package passed nine, with the same caret failure as the sweep. This difference remains open for the replay target.

The target's original slow-IME test passed in the clean source and packaged control (`19dcf478a`, with only the common mailbox and CC/BCC patches) and in the interim starred package. It failed on caret position in interim Markdown-only `d37d606b4` and combined `2ad7ce5a8` packages. After `e1d391768` the rebuilt Markdown-only package `9a0d3ab55` passed the same test twice. The newer regression tests also exercise focus without an HTML rewrite, rich reply conversion, and exact source refresh after returning from a pop-out.

The clean upstream and interim combined packages both reproduced an early reply with the `initial` default configured and the signature composer extension still unregistered. Both drafts lacked a signature before reaching the editor. The smoke test waits for activation and retains the signature rendering assertion. The [upstream backlog item](../../.tasks/20261221T0122-initial-reply-signature.md) records the startup race.

On the exact combined package `545998a2e`, the updater remained unsupported with automatic checks enabled and both manual commands invoked. The update feed, menu commands, and General preferences switch were absent. The app delivered rendered Markdown over loopback SMTP using a fresh copy of the stable synthetic profile and `--use-mock-keychain`. Loopback IMAP observed one Inbox and one Sent copy with the same Message-ID.

The `verification/` directory beside the ZIP contains the result logs, failure traces, and patch range diff. The raw build logs and additional checks are in `/tmp/ms-rehearsal.bDPVwk`.
