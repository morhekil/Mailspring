---
title: Reduce the first Inbox refresh after query agent idle
status: backlog
parent: 20261222T0047-investigate-all-inboxes-latency
created_at: 2026-12-22T00:55:00+11:00
---

The background SQLite query process exits after five idle seconds. In a
four-account, 150,000-message synthetic profile, the first trash refresh
spent 204 ms waiting for the cold agent, including 5 ms inside SQLite.
Warm round trips took 2–22 ms in the same run.

Measure cold and warm latency before changing the agent lifecycle.
Preserve off-renderer reads for sparse folders and deep pages, and check
that quitting or reloading releases the agent and its database handles.
Probe and samples are in `/tmp/sluggish-delta-agent.cjs` and
`/tmp/sluggish-list-agent-after.log`.
