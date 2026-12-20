---
title: Keep starred conversations first
status: in-progress
parent: 20261220T2205-mailmate-workflows
created_at: 2026-12-20T22:05:41+11:00
---

## Behavior

Add **Show starred conversations first**, off by default, under Mail → Reading. This is one global preference for normal folder and label views, including Inbox, unified Inbox, and Sent. Keep all matching conversations visible. Within each group preserve the folder's existing date order. Search, Drafts, and the dedicated Starred and Unread views keep their existing behavior.

## Implementation

1. Add a failing folder-query test around [CategoryMailboxPerspective](../app/src/mailbox-perspective.ts). Seed an older starred conversation and a newer unstarred one. Assert starred-first ordering when enabled, ordinary order when disabled, and sent-timestamp ordering in Sent. Exercise a limited result window so the old starred conversation must be selected by SQLite.
2. Use the queryable [Thread starred field](../app/src/flux/models/thread.ts) as the primary sort key. Preserve the explicit sent sort and add the normal received-date sort explicitly on the enabled path because [ModelQuery](../app/src/flux/models/query.ts) only adds its default order when there are no explicit sort keys. Keep the existing folder membership and deduplication rules.
3. Add the preference to [config-schema](../app/src/config-schema.ts), using the existing [Mail preference rendering](../app/internal_packages/preferences/lib/tabs/preferences-mail.tsx). Refresh the active folder on a toggle. [ThreadListStore.createListDataSource](../app/internal_packages/thread-list/lib/thread-list-store.ts#L30) clears focus on folder changes. Preserve the open thread, keyboard cursor and selected IDs across a sort refresh without changing real folder navigation. Use the existing [query subscription](../app/src/flux/models/query-subscription.ts#L181) for star changes.
4. Measure the generated query and folder-open time with the same large fixture used for the baseline. The category subselect can use only fields listed in `joinQueryableBy`, which omits `starred`. Compare plans and timings with the preference on and off before considering a database or sync-engine change. Preserve correctness for unified views and overlapping categories.

## Verification

- Focused unit and integration coverage in [mailbox-perspective-spec](../app/spec/mailbox-perspective-spec.ts), [query-spec](../app/spec/models/query-spec.ts), and [query-subscription-spec](../app/spec/models/query-subscription-spec.ts) where the behavior belongs.
- In the [thread-list smoke spec](../playwright/tests/thread-list.spec.ts), star and unstar while a folder is open. Verify the row moves in both directions, keyboard focus stays on the selected conversation, and switching folders retains the preference. Reopen a folder after restarting to verify preference persistence.
- Compare normal Inbox, unified Inbox, a custom folder and Sent. Include equal-date rows, a flagged conversation outside the initial window, and a thread that appears in overlapping labels. Verify list membership is unchanged.
- Document where the preference lives and that it applies to conversation stars.

## Acceptance

- Toggle the preference in both directions with an open thread and with multiple rows selected. Star a row deep in the list and unstar a row that will move beyond the loaded window. Verify the same conversation stays open, the selection remains intact and the next keyboard action targets the intended conversation.
- Compare ordered IDs across consecutive windows with the full result. Check for missing or duplicate IDs at equal timestamps and group boundaries. Confirm Search, Drafts, Starred and Unread retain their previous order.
- Repeat the [baseline measurements](20261220T2205-verify-upstream-baseline.md) with sorting off and on. Record both sets of plans and timings against the budget. If the enabled query exceeds it, investigate the SQL before shipping. Keep the disabled path unchanged.
