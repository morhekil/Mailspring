# 150 KB Markdown draft performance

The composer passed ten serial T10.4 runs on `14f100659`, based on `e45688d2f`. The highest
key-to-frame p95 was 49.0 ms and the longest task was 76 ms. Standalone scrolling passed seven of
ten T10.3 runs. Traces on both the integrated baseline and the measured revision showed the
renderer waiting for compositor commit completion while background raster tasks finished.

Run the composer and standalone gates separately in a quiet window with synthetic profiles.
Use a different output directory and standalone server port for each run.

```sh
MAILSPRING_E2E_BACKGROUND=1 npm run test:e2e -- compose-markdown-perf -g '150 KB draft' --repeat-each=10 --workers=1 --trace=off
```

From `markdown-editor/`:

```sh
npm run test:browser -- tests/performance.spec.ts -g T10.3 --repeat-each=10 --workers=1 --trace=off
```

## Earlier runs

[T10.4](../../plans/markdown-inline-editor.md#t10-performance) requires p95 below 50 ms from a key to the next frame and no task over 100 ms. The early standalone runs met it. The early composer runs missed it intermittently. The first two sets were measured on 2026-12-23 on an Apple M1 Max, in the hidden dev app, with the CPU 33 to 48% idle on average.

| p95 to the next frame | Start | Middle | End | Passed |
|---|---|---|---|---|
| Before the two fixes | 51–143 ms | 101–153 ms | 40–57 ms | 0 of 6 |
| After | 41–58 ms | 36–64 ms | 31–37 ms | 5 of 10 |

The fixes are in `composer-editor-markdown.tsx` (`skipReactSelectionSaving`) and `composer.less` (`pointer-events` on `.md-editor`). After them, no task took over 100 ms. Four of the five failures were at the start of the draft and one in the middle.

## T10.4 after group containment

On 2026-12-23 the hidden dev composer passed 8 of 10 runs. Only runs 1 and 2 missed the strict under-50 ms target, both at the start. Times are in milliseconds. CPU idle averaged 55%, so these runs cannot isolate the effect of containment from the change in machine load.

| Run | Start p95 | Middle p95 | End p95 | Longest reported task |
|---|---|---|---|---|
| 1 | 50.0 | 35.7 | 34.0 | None |
| 2 | 61.8 | 34.6 | 31.6 | 61 |
| 3 | 43.7 | 40.2 | 32.9 | None |
| 4 | 47.8 | 42.3 | 33.5 | None |
| 5 | 34.8 | 34.5 | 30.2 | 50 |
| 6 | 43.6 | 35.1 | 29.5 | None |
| 7 | 46.9 | 33.4 | 30.6 | None |
| 8 | 41.4 | 34.9 | 32.1 | 52 |
| 9 | 43.9 | 34.9 | 35.3 | None |
| 10 | 42.3 | 35.3 | 32.2 | None |

## Earlier first-key traces

The p95 of 40 keys is the second-slowest one, so two slow keys fail a position. A usual key takes about 30 ms of CPU on the main thread.

- The first key turns a heading into a shorter paragraph. In a hidden Electron trace the hit test spent 10.9 ms of CPU preparing to repaint the shifted blocks. With CSS layout and style containment on groups, prepaint took 1.8 ms. Groups with a horizontal rule at an edge keep their normal layout so the margins between rules still collapse.
- Chromium also spent 20.4 ms applying a spellcheck reply (`SpellChecker::markAndReplaceFor`) during the first frame in the original trace. That work can land in different frames. The editor still checks spelling.
- In a separate trace after containment, Chromium spent 14.7 ms of CPU hit testing in `OverlayInterstitialAdDetector::MaybeFireDetection` on key seven. The ten timed runs had tracing off.
- Other slow keys used only about half of their time on the CPU, so the machine's load causes some failures.

Per key, the profile before the fixes showed parsing at 9 ms, setting the selection at 6 to 7 ms, rendering the email HTML at 4 ms, the layout at 4 ms and `splitMarkdownBody` at 2 ms. The last one runs twice per key.

## Scrolling (T10.3, standalone)

2 of 10 runs had a task over 100 ms, and 1 of 10 for `9320e3cd6`. In traces of both builds the main thread waited in `ScrollLayer` and used 11 to 15 ms of CPU. The later traces below identify the compositor wait.

## Rerun on `5ff1556f5`

On 2026-12-23 an Apple M1 Max with macOS 26.6.2 ran each gate serially with tracing off. The
composer used hidden non-focusable Electron 45.6.1 windows, fresh synthetic profiles, local
Crashpad, loopback mail settings and the pinned engine `4b0662f61`. An initial launcher attempt
failed all ten cases at fixture migration through a symlink. The rerun used a launcher that invoked
the supplied executable at its original path beside its ICU data. CPU idle averaged 37.9% in the
composer rerun. Other test workers held their workloads for the timing window.

| Run | Start p95 (ms) | Middle p95 (ms) | End p95 (ms) | Longest reported task (ms) |
|---|---:|---:|---:|---:|
| 1 | 50.6 | 36.8 | 36.2 | None |
| 2 | 47.6 | 37.9 | 32.9 | None |
| 3 | 47.9 | 43.1 | 34.1 | None |
| 4 | 50.0 | 46.2 | 37.6 | None |
| 5 | 45.0 | 48.2 | 35.2 | None |
| 6 | 49.0 | 37.6 | 29.6 | None |
| 7 | 42.5 | 36.9 | 30.7 | None |
| 8 | 46.7 | 42.7 | 33.3 | 55 |
| 9 | 51.0 | 40.4 | 39.1 | 52 |
| 10 | 49.0 | 36.2 | 33.1 | None |

T10.4 passed 7 of 10. The three misses occurred at the start. T10.3 passed 10 of 10 in headless
Chromium 147.0.7727.15. Runs 3, 4 and 9 reported one long task each, at 60, 56 and 83 ms.
The other seven reported none.

A separate CDP trace at the start of the draft measured 63.9 ms to frame one. The key spent
51.3 ms in `beforeinput`, including 5.8 ms synchronizing the selection and 6.1 ms in V8 minor GC.
The eleventh key spent 70.6 ms in `beforeinput` with 33.2 ms of renderer CPU. The thirty-eighth
spent 13.7 ms synchronizing the selection, with 7.2 ms of CPU. The trace reproduces both
synchronous editor cost and time off the renderer thread in slow frames. The older spelling
and hit-test spikes above did not appear in these traced frames.

The [composer unit spec](../../app/spec/components/composer-editor/composer-editor-markdown-spec.tsx#L69-L116)
checks one parse, synchronous HTML and source updates, and spellcheck configuration on short input.
The [reply typing smoke](../../playwright/tests/compose-markdown-typing.spec.ts#L90-L114) times input above a
long quote. The [standalone scroll smoke](../../markdown-editor/tests/editor-scroll.spec.ts#L30-L60)
checks caret visibility and scroll position in small drafts. The dedicated T10.3 and T10.4 specs
cover the 150 KB workload.

### Chunked source comparison trial

The candidate compared matching source in 1,024-character chunks before checking layout nodes.
In an interleaved Node CPU probe with parsing and initial layout outside the measurement, median
relayout time fell from 4.11 to 3.76 ms at the start, 3.83 to 3.50 ms in the middle and 4.03 to
3.68 ms at the end. A separate HTML escaping probe saved 0.13 ms at the median and stayed out of
the candidate.

| Run | Start p95 (ms) | Middle p95 (ms) | End p95 (ms) | Longest reported task (ms) |
|---|---:|---:|---:|---:|
| 1 | 49.8 | 36.2 | 31.8 | None |
| 2 | 48.1 | 35.5 | 31.2 | None |
| 3 | 48.3 | 34.0 | 37.4 | 62 |
| 4 | 61.8 | 36.3 | 33.2 | 68 |
| 5 | 50.3 | 38.8 | 32.3 | 51 |
| 6 | 59.7 | 37.4 | 34.3 | 55 |
| 7 | 47.0 | 43.3 | 33.8 | None |
| 8 | 42.6 | 42.3 | 49.5 | 56 |
| 9 | 46.1 | 38.3 | 36.6 | None |
| 10 | 45.2 | 42.5 | 39.3 | None |

The composer again passed 7 of 10 with all misses at the start. CPU idle averaged 36.7%. The
candidate passed 491 Node tests, 145 focused Chromium tests, 33 Jasmine specs and six Electron
smokes covering spelling, old drafts and sent spacing. Strict Playwright, standalone and app
typechecks passed. The layout change was discarded after the composer gate failed.

Standalone scrolling repeated 9 of 10. Runs 2, 5 and 8 reported longest tasks of 84, 156 and
55 ms. The scroll test mounts the draft and scrolls without an edit, so it never calls the changed
relayout path. The wait behind the 156 ms task remains unidentified.

Raw logs, load samples and the separate CDP trace are in `/private/tmp/ms-typing-perf.5ff1556f5`.

## Follow-up on `e45688d2f`

The body-boundary change `434c36d76` passed three tracing-off composer probes, with start, middle
and end p95 values of 47.4/34.5/30.4, 47.1/34.3/29.9 and 44.1/35.3/30.0 ms. No run reported a
long task. Two body splits took 1.04 ms at median and 1.54 ms at p95 in a separate Node CPU probe.

The inline-cache change `7f2ca513c` saved 2.01 ms median parser CPU on the standard fixture and
2.71 ms on a distinct-paragraph draft in an interleaved Node probe. The frozen `e45688d2f`
comparator measured reductions of 2.12 and 3.97 ms under a busier load. A renderer loop and
prose-only HTML cache prototype measured 3.31 and 2.94 ms median renderer CPU, against 4.07 ms
for the original renderer. The branch kept the parser cache.

The archived engine still matched `4b0662f61`. The first launch from scratch exited during all
ten fixture migrations because its executable path lacked the Mailspring product directory name.
The pinned binary and ICU files passed migration after the directory was named `Mailspring-engine-4b0662f61`.

| `7f2ca513c` composer run | Start p95 (ms) | Middle p95 (ms) | End p95 (ms) | Longest reported task (ms) |
|---|---:|---:|---:|---:|
| 1 | 45.8 | 33.8 | 30.5 | None |
| 2 | 39.0 | 41.8 | 31.1 | None |
| 3 | 49.0 | 33.0 | 31.3 | None |
| 4 | 38.1 | 35.6 | 32.1 | None |
| 5 | 39.0 | 33.9 | 28.1 | None |
| 6 | 60.1 | 31.3 | 28.8 | 70 |
| 7 | 31.6 | 33.0 | 32.0 | None |
| 8 | 41.4 | 32.4 | 33.4 | 54 |
| 9 | 42.0 | 31.5 | 30.5 | None |
| 10 | 44.5 | 30.5 | 31.5 | None |

The composer passed 9 of 10 with 38.4% mean CPU idle. Only run 6 missed. Its start-of-draft
`beforeinput` p95 was 53.8 ms. The standalone scroll gate passed 4 of 10 with 34.0% mean CPU idle.
Longest tasks by run were 356, 406, 114, 745, none, 245, none, 80, 170 and 51 ms.

In a separate trace on `e45688d2f`, three scroll tasks took 1,043, 702 and 123 ms. In each, the
renderer waited inside `LayerTreeHost::WaitForCommitCompletion` under `ScrollLayer`. A background
`RasterTask` used 0.3–0.5 ms of CPU and finished within 0.3–1.9 ms of the wait ending. A matched
trace on `7f2ca513c` reported no long tasks. This reproduces the compositor wait in the integrated
baseline before the composer and parser changes.

The caret test exposed six range measurements for one visible-caret keystroke. `5decc4be3`
reduced that to one and passed the nested-scroll check, 119 focused Chromium checks and the
composer click-while-scrolling smoke. The earlier integrated candidate passed 491 Node tests,
4,592 app Jasmine specs, 544 standalone Chromium checks excluding the timing specs, and 28
composer Electron smokes. Strict Playwright and standalone typechecks passed on the caret change.

Follow-up raw logs, load samples and CDP traces are in `/private/tmp/ms-typing-perf.e45688d2f`.

| `5decc4be3` composer run | Start p95 (ms) | Middle p95 (ms) | End p95 (ms) | Longest reported task (ms) |
|---|---:|---:|---:|---:|
| 1 | 39.9 | 36.5 | 36.3 | None |
| 2 | 43.3 | 52.5 | 36.8 | 58 |
| 3 | 40.2 | 33.2 | 30.3 | None |
| 4 | 42.8 | 33.6 | 30.0 | 54 |
| 5 | 44.0 | 32.7 | 26.4 | None |
| 6 | 43.7 | 31.9 | 31.8 | None |
| 7 | 42.8 | 28.5 | 32.2 | None |
| 8 | 38.1 | 44.1 | 31.9 | None |
| 9 | 39.9 | 31.9 | 26.6 | None |
| 10 | 42.6 | 37.9 | 36.0 | None |

The caret revision passed 9 of 10 composer runs. The only miss was the middle of run 2, and mean
CPU idle was 40.9%. Standalone scrolling passed 6 of 10 with 38.2% mean CPU idle. The longest
tasks by run were none, none, 179, 185, none, 73, 384, 344, none and none ms.

## Final run on `14f100659`

The HTML renderer now reuses unchanged top-level prose without square-bracket syntax and writes
each edit's HTML synchronously. Its median CPU time dropped from 4.37 to 3.45 ms on the standard
fixture and from 2.39 to 1.31 ms on distinct prose. A deterministic corpus probe compared 9,000
consecutive edits with full rendering. Final checks passed 492 Node tests, 4,592 app Jasmine
specs, 65 Chromium spacing and parity checks and nine composer Electron smokes. Strict Playwright,
standalone and app typechecks passed.

| Composer run | Start p95 (ms) | Middle p95 (ms) | End p95 (ms) | Longest reported task (ms) |
|---|---:|---:|---:|---:|
| 1 | 36.9 | 31.3 | 33.5 | None |
| 2 | 45.5 | 43.1 | 26.2 | None |
| 3 | 49.0 | 32.8 | 27.5 | None |
| 4 | 40.5 | 43.0 | 30.7 | 75 |
| 5 | 48.7 | 35.5 | 34.5 | None |
| 6 | 36.2 | 37.4 | 28.9 | None |
| 7 | 42.2 | 30.8 | 26.8 | None |
| 8 | 38.2 | 28.5 | 28.2 | None |
| 9 | 46.7 | 39.7 | 31.9 | 76 |
| 10 | 42.3 | 34.1 | 28.5 | None |

All ten composer runs passed serially with tracing off and mean CPU idle of 35.8%. Each ran in
a fresh synthetic profile with hidden non-focusable Electron 45.6.1 windows, local Crashpad and
engine `4b0662f61` beside its ICU files. This was a development build.

The final standalone Chromium 147.0.7727.15 repeat passed 7 of 10 at 30.6% mean CPU idle. The
longest tasks by run were 91, 132, none, 391, 62, none, 70, 216, none and none ms. A separate
trace on the same revision showed the integrated baseline's compositor wait again. Its 113, 341
and 232 ms scroll tasks included 100, 328 and 219 ms in `LayerTreeHost::WaitForCommitCompletion`.
The renderer used 0.02–2.84 ms of CPU in those waits. The last raster tasks completed within
0.3–1.5 ms of the corresponding waits ending.
