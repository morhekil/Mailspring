# Starred-first verification

Tested Mailspring 2.0.2 (`17058b9f4`) and the starred-first candidate
(`6394fb4ad`) on an Apple M1 Max with 64 GB RAM, macOS 26.6.2 (25G83),
Node 24.16.0, SQLite 3.53.2, and pinned Mailsync `6f548477`. Each run
used an isolated profile seeded with 150,000 conversations across two
synthetic accounts, including 7,895 starred conversations and 7,318
conversations shared by the two overlapping folders. The fixture includes
equal received timestamps and different sent and received orders.

## Reproduce

From a macOS GUI terminal, install the pinned dependencies in both worktrees.
Use the candidate's runner from each working directory. It seeds a fresh
profile with the [Playwright fixture](../../playwright/fixtures/synthetic-mailbox.ts)
and prints rendered timings, generated SQL, query plans, and SQLite samples as
JSON lines. `BENCH_SAMPLES=1` runs a quick check.

```sh
bench=/absolute/path/to/candidate/scripts/benchmark-starred-first.js
(cd /absolute/path/to/stock && node "$bench" off > stock.jsonl)
(cd /absolute/path/to/candidate && node "$bench" off > candidate-off.jsonl)
(cd /absolute/path/to/candidate && node "$bench" on > candidate-on.jsonl)
```

The SQLite cases use 200 rows at offset 0, 50 at offset 200, and 200 at
offset 5,000. The rendered cases measure from activating the folder to
the first row, then scroll to the end of the loaded window and wait for
a newly fetched row to render. Each run uses a 1440 × 900 window.

## Results

The budget for enabled p95 was the stock p95 plus the greater of 5 ms
or 20%. The rendered run used 25 visits per view and mode, with the first
visit reported separately and 24 samples in the warm p95. All comparable
warm rendered cases met the budget.

| View                | First-visit open, stock → enabled | Warm p95 open, stock → enabled |                  Warm p95 next window, stock → enabled |
| ------------------- | --------------------------------: | -----------------------------: | -----------------------------------------------------: |
| Inbox               |                    54.5 → 29.9 ms |                 64.4 → 24.4 ms |                                        243.1 → 21.5 ms |
| Unified Inbox       |                    71.9 → 30.3 ms |                 67.8 → 22.5 ms |                                        305.5 → 28.5 ms |
| Custom folder       |                    92.5 → 66.6 ms |                 45.1 → 23.4 ms |                                        103.4 → 27.5 ms |
| Sent                |                    91.7 → 31.9 ms |                 44.6 → 22.9 ms |                                        114.0 → 31.4 ms |
| Overlapping folders |                    63.7 → 35.6 ms |                 44.0 → 25.6 ms | Stock stalled after its first window – enabled 30.6 ms |

First visits start after the renderer loads and can include database-agent
startup. They do not simulate an empty OS disk cache. The stock overlapping
query returned 169 conversations from a 200-membership window, and the
rendered list stopped scrolling at that window. See the
[stock pagination follow-up](../../.tasks/20261221T0035-fix-overlapping-category-pagination.md).

All 15 disabled SQL strings matched stock byte for byte. Stock uses the
category membership index and sorts its results. Enabled uses the existing
received or sent category-date index for each star group and removes
overlapping memberships before the limit. Warm direct SQLite p95 met the
budget in nine of ten initial and incremental queries. The overlapping
incremental query measured 20.3 → 47.8 ms at p95, with a 16.6 → 13.7 ms
median. Stock could never reach that next window through scrolling. Some
direct queries at offset 5,000 also exceeded their budget as they scanned
for enough starred rows. Sent measured 28.1 → 140.0 ms at p95. The rendered
open and next-window measurements used the stock schema and engine.

The original raw results are in
`/private/tmp/mailspring-starred.uwqwBe/stock-render-repeat.jsonl`,
`feature-render-repeat.jsonl`, `stock-bench.jsonl`, and
`implemented-bench.jsonl`, all in the same directory. The checked-in
runner's quick checks produced `versioned-stock.jsonl` and
`versioned-feature.jsonl` in that directory.

## Functional checks

The focused Jasmine run passed 117 specs. The combined Playwright run passed
36, including the switch, current focus and selection, moving a conversation
past the current window in both directions, the next keyboard target,
switching folders, and restart. The star smoke cases use the real command
handler and subscription with a synthetic persisted Mailsync delta.
The deep-window case also delivers a message update from the previous
window while the new page is pending and verifies the open row is revealed.

```sh
npm test -- --lang=en-US --spec-file-pattern='mailbox-perspective-spec|query-spec|query-subscription-spec|preferences-mail-spec'
npm run test:e2e -- thread-list.spec.ts compose.spec.ts
```
