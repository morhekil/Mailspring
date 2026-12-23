# Jasmine process exit on macOS

On macOS, Mailspring disables Chromium's bounce-tracking database when
Jasmine starts with `--test` or Playwright starts with `PLAYWRIGHT=1`. Mailspring
adds `DIPS` to the disabled Chromium features at startup and preserves any
features the caller already disabled. Ordinary launches keep their Chromium
feature settings.
See the [Playwright quit verification](../../playwright/TESTING-GUIDE.md#shutdown-on-macos).

After the console reporter prints the results, the
[terminal reporter](../../app/spec/spec-runner/terminal-reporter.ts) calls
`AppEnv.exit`. That path emits `will-exit` and calls Node's `process.exit` in the
Electron main process. The [launcher](../../scripts/test.js) returns the child's
exit status to the shell. Verify the OS process exit even when Jasmine prints a
passing summary or Node emits its `exit` event.

## Shutdown investigation

Two full runs on `f493ad976` reported 4,567 passing specs and stayed alive.
In one native sample, Chromium's main thread was waiting in
`TaskTracker::CompleteShutdown()` while `BtmDatabase::Init()` was committing
to SQLite's WAL. The serial sample reached the same shutdown wait and
captured a background worker posting a task reply. It did not identify
that worker's original task.

The [Quick Look unit spec](../../app/spec/quickpreview-ipc-spec.ts) emits
`will-quit` on a mock app, and the [Quick Look smoke](../../playwright/tests/quicklook-quit.spec.ts)
quits through the regular app lifecycle. The Jasmine reporter emitted
`will-exit`, Node `exit` and Electron `quit` during the comparison runs.
Quick Look's `will-quit` cleanup was outside that path.
The [default CI Jasmine job](../../.github/workflows/test.yaml) runs on Ubuntu
and cannot exercise the macOS shutdown path.

The matched source suites ran serially with Electron 45.6.1 on macOS 26.6.2.
Each used a fresh temporary home and launch profile, hidden non-focusable
windows, local Crashpad with uploads disabled and intercepted delivery.
The baseline and both sides of the Quick Look change exited cleanly on
rerun, with Chromium's `DIPS` database still present.

| Source revision | Jasmine passing | Launcher status | Time from summary to exit |
| --- | ---: | ---: | ---: |
| `438ce7ac0` comparison base | 4,565 | 0 | 5.43 s |
| `f493ad976` reported revision | 4,567 | 0 | 0.43 s |
| `fed31d89f` before Quick Look cleanup | 4,570 | 0 | 1.08 s |
| `fb7a44954` with Quick Look cleanup | 4,571 | 0 | 0.22 s |
| `a5d216282` with the Jasmine safeguard | 4,571 | 0 | 1.60 s |
| Same safeguard, fresh profile | 4,571 | 0 | 10.10 s |

The verification check failed before the change because Chromium created a
`DIPS` database. Both full runs with the safeguard passed the check. A focused
run passed both the Crashpad and Quick Look specs. A deliberately failing spec
in a disposable snapshot verified launcher status 1.
