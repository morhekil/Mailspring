---
title: Bring typing in 150 KB drafts reliably under 50 ms in the composer
status: in-progress
created_at: 2026-12-22T23:45:44+11:00
---

[T10.4](../plans/markdown-inline-editor.md#t10-performance) allows 50 ms at p95 from a key to the next frame, and no task over 100 ms. The standalone editor meets it. The composer still misses it on some runs. The first two sets were measured on 2026-12-23 on an Apple M1 Max, in the hidden dev app, with the CPU 33 to 48% idle on average.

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

## What is left

The p95 of 40 keys is the second-slowest one, so two slow keys fail a position. A usual key takes about 30 ms of CPU on the main thread.

- The first key turns a heading into a shorter paragraph. In a hidden Electron trace the hit test spent 10.9 ms of CPU preparing to repaint the shifted blocks. With CSS layout and style containment on groups, prepaint took 1.8 ms. Groups with a horizontal rule at an edge keep their normal layout so the margins between rules still collapse.
- Chromium also spent 20.4 ms applying a spellcheck reply (`SpellChecker::markAndReplaceFor`) during the first frame in the original trace. That work can land in different frames. The editor still checks spelling.
- In a separate trace after containment, Chromium spent 14.7 ms of CPU hit testing in `OverlayInterstitialAdDetector::MaybeFireDetection` on key seven. The ten timed runs had tracing off.
- Other slow keys used only about half of their time on the CPU, so the machine's load causes some failures.

Per key, the profile before the fixes showed parsing at 9 ms, setting the selection at 6 to 7 ms, rendering the email HTML at 4 ms, the layout at 4 ms and `splitMarkdownBody` at 2 ms. The last one runs twice per key.

## Scrolling (T10.3, standalone)

2 of 10 runs had a task over 100 ms, and 1 of 10 for `9320e3cd6`. In traces of both builds the main thread waited in `ScrollLayer` and used 11 to 15 ms of CPU. What it waited for is not known.

## Done when

- `compose-markdown-perf.spec.ts` passes 10 of 10 runs with its limits unchanged and nothing else running:
  `MAILSPRING_E2E_BACKGROUND=1 npm run test:e2e -- compose-markdown-perf -g '150 KB draft' --repeat-each=10`
- T10.3 passes 10 of 10, or the reason for the waits is known.

The [standalone Enter measurement](../markdown-editor/README.md#enter-in-a-long-draft) records the cost of laying out blank lines. The gates above cover scrolling and printable keys.
