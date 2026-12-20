# Replay rehearsal on post-2.0.2 upstream

Rehearsed on `caf446392911ceeee4596eafa66817d960b43564`, nine commits after stable `2.0.2` (`17058b9f4`). The target is unreleased. Each replay branch started from that same upstream commit. The corresponding stable IME fix is `4b2276df1`, tagged `personal-v2.0.2-r1`. The smoke tests use the signature-readiness change in `b2ec9dbe4`.

| Replay | Branch | Built commit |
| --- | --- | --- |
| Starred-first | `rehearsal/starred-caf446392` | `07306e88b39d8aca00516e224b36608bc18bd8cf` |
| Markdown | `rehearsal/markdown-caf446392` | `09b52aeec7d6484d3bfc3d6336cb60dc4ec23556` |
| Both features and updater patch | `replay/ime-caret-545998a2e` | `b9cd68c2879ee025100845022292921a0a3c5595` |

## Patch selection

- Shared test prerequisites are `ad4e3cac2` for seeded mailboxes, `c44e46c48` for the CC/BCC selector, and `251ee63be` for the prepared-profile launcher. In the tested historical replay, the equivalent launcher is `697868103` on Markdown-only and part of the starred focus patch on the starred and combined branches.
- Starred-first source patches are `fb0dadc9e`, `3f9c68801`, `246e42871`, `fff49017e`, `1be112d09`, `6dbdcedc0`, and `a5acea80c`. The original cherry-pick of `6dbdcedc0` reported a modify/delete conflict for the benchmark document. Replaying the pagination record and benchmark documentation first let it apply cleanly. Git also merged the starred instructions into the rewritten upstream README.
- Markdown source patches are `f383bd0d1`, `041b1c5be`, `93d769093`, `c725e0430`, `7788f9f25`, `c765da3ef`, `0ffcde5cf`, `77cef8a3b`, `901ae5790`, `8d5ed3860`, `1432a00c0`, `f0f7f5a16`, `5fcf5e4b1`, `e1d391768`, `23a38a40d`, `70730ec32`, `c975c5e4e`, `aefa89a95`, and `a1c6fea3f`. Replay IME fix `b9cd68c28` adapts the startup-order change to the newer upstream code and adds the inline reply test. It applied cleanly to Markdown-only. The prepared-profile launcher lets the From-switch smoke seed both accounts without starred application code.
- The combined package uses updater patch `16478b4cb`, replayed from equivalent historical ref `db6776aa6`. The package's launcher retains the prepared-profile argument and selects the packaged executable via `MAILSPRING_E2E_EXECUTABLE`.

Stable 2.0.2 verification covered the date locale patch `98cc52f6c`. The target Jasmine attempts reached database migration but did not report spec results before stopping. The replay retained the target's date code and specs. See the stable release record for its Jasmine results.

## Build and artifacts

Built arm64 with Node 24.16.0, Electron 45.6.1 and the upstream Mailsync pin `6f54847721ccb28108343489ffc4d2bd736dce63`. Reused the verified stock dependencies for the identical base lockfiles and installed the Markdown lock entries for the Markdown worktrees. The packaged engine SHA-256 is `1d2d6d8c40374b4b4fd9ec4825fb06fec1aef96c07ad242a7bf16f92f7fcea53` in all three packages. Each app embeds its replay commit and the archived manifests confirm the two feature payloads build independently.

Used the [local `.icns` build procedure](personal-release.md) with an isolated `TMPDIR` per build. The packaging download could not resolve `github.com`, so the retries used a loopback mirror serving the cached Electron ZIP and checksums shipped with Electron's npm package. The verified ZIP hash is `dc75a922132e76691ab5fbbbd35c57faf0f584752ceb047cdb1cd207b3711eec`. The local bundles launch with linker ad hoc executable signatures. Strict bundle verification reports a missing resource seal. Distribution signing and notarization are outside this rehearsal.

The independent bundles are in `app/dist/Mailspring-darwin-arm64/Mailspring.app` under `/Users/Saruman/orca/workspaces/mailspring-replay-starred` and `/Users/Saruman/orca/workspaces/mailspring-replay-markdown`. Their `app.asar` SHA-256 values are `db16b404d97568f250383fbf6979eafb59a96f5c255a82c6e8ccbd2826ac9253` and `91d047004f328e3467740c40cf8b23df0b02a3e66936c681630bdfc7f9d214c8`, respectively.

The corrected combined ZIP is `/Users/Saruman/Projects/Mailspring-release-evidence/rehearsal-caf446392/Mailspring-caf446392-b9cd68c28-darwin-arm64.zip`, beside its extracted app. ZIP SHA-256 is `39012fb27940dc17867277a84717fe05fe463c015e1201015381cf92569f9505`.

## Verification

Verification used Orca's macOS graphical session and fresh synthetic profiles. `MAILSPRING_E2E_EXECUTABLE` selected each packaged binary. The launch smoke checked the executable path, profile path, and absence of `--dev`.

Lint and TypeScript checks passed. The starred-first package passed all four focused checks, including navigation after moving a thread beyond the current window.

The corrected Markdown-only package passed the ten-case Compose prefix in one profile, including the slow IME caret check and Tab navigation. The separate feature sweep passed eight of ten cases, including the new inline IME test. Playwright reported `Page.handleJavaScriptDialog: No dialog is showing` while closing pop-outs in the fallback and handoff cases. Both passed unchanged in fresh profiles on the same package.

The earlier combined package `545998a2e` passed 52 of 54 cases. One pop-out failed to start with `ENOENT` writing the Less compile cache's `imports.json`. A fresh retry on the same package passed the handoff assertions. The other failure was the IME caret assertion after six earlier compose tests shared one profile. The input inserted `ok 你好`, but the caret stayed after `ok `. The clean upstream control (`19dcf478a`) passed all ten tests in the matching one-profile prefix.

The Markdown composer imports rich-editor paste helpers. That path loaded Slate before the Chrome workaround removed `onbeforeinput`. Slate cached support for the newer input events, then restored its stale selection after Chromium committed the candidate. The correction loads the workaround before Slate. The corrected combined package passed the original ten-case prefix in one profile, including preedit and caret assertions, and passed 54 of 55 cases in the wider sweep. The one remaining case timed out waiting for a signature. The same test passed on the unchanged archived app with the activation wait from `b2ec9dbe4`.

The clean upstream and interim combined packages both reproduced an early reply with the `initial` default configured and the signature composer extension still unregistered. Both drafts lacked a signature before reaching the editor. The smoke test waits for activation and retains the signature rendering assertion. The [upstream backlog item](../../.tasks/20261221T0122-initial-reply-signature.md) records the startup race.

The earlier combined package `545998a2e` passed the updater runtime check and delivered rendered Markdown over loopback SMTP using a fresh copy of the stable synthetic profile and `--use-mock-keychain`. Loopback IMAP observed one Inbox and one Sent copy with the same Message-ID. The corrected package's selected sweep covered synthetic Send. The live transport evidence remains tied to `545998a2e`.

The `verification/` directory beside the ZIP contains the result logs, failure traces, and patch range diff. The raw build logs and additional checks are in `/tmp/ms-rehearsal.bDPVwk`.
