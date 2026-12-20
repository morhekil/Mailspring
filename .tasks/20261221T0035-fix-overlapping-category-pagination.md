---
title: Page overlapping categories by conversation
parent: 20261220T2205-keep-starred-conversations-first
created_at: 2026-12-21T00:35:31+11:00
---

Stock 2.0.2 (`17058b9f4`) can stop scrolling early when a mailbox perspective
combines categories from the same account. Its category subquery applies
`LIMIT` to membership rows. The outer query then returns each conversation
once, so the rendered list can treat a short page as the end of the folder.

The synthetic fixture with 150,000 conversations reproduced this with
`mail1-travel` and `mail1-spain` (7,318 overlapping conversations). A stock
query with `LIMIT 200 OFFSET 0` returned 169 conversations. An Aqua Playwright
probe scrolled the merged folder to the bottom and found no subsequent
rendered page. See [the category query](../app/src/mailbox-perspective.ts) and
[ModelQuery's category subquery](../app/src/flux/models/query.ts).

Cover a folder with overlapping memberships near a page boundary. Require
every ID to appear once across successive windows, and verify the rendered
list can scroll into the next window. The starred-order work preserves the
stock query when its preference is off.
