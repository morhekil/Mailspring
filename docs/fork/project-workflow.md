# Working on this fork

Follow the [repository instructions](../../AGENTS.md) for coding, tests and documentation. Use these practices to coordinate work and verify changes across Mailspring.

## Plan and coordinate

- Prototype unfamiliar behavior in a focused prototype. Exercise the hardest cases before choosing a dependency. For a new interaction, test it yourself and give the user a hands-on review before wider integration.
- For any multi-step task – be an orchestrator and product owner, conserve your own context and start Orca subagent for all work (writing code, reviewing results, testing, research). Use Orca delegation, give each worker a bounded task and clear file ownership. Match worker's model and effort to the task, favouring Claude for visual assessments when available. Start a fresh worker for each new task. Reuse a worker for a follow-up where its context helps, then retire it when the work settles.
- Start every worker with auto-cleanup timeout in Orca, and make sure that unneeded workers do not remain alive indefinitely
- Record the baseline revision and local changes before editing. Coordinate overlapping files, preserve unrelated edits, and wait for workers to finish before staging the agreed files. Record unresolved findings and their evidence in linked task notes.

## Reproduce the user's flow

- Match the user's settings, starting state and actions in a synthetic profile. Drive the normal UI and assert the state the user can see. For timing bugs, capture the event sequence. For performance work, match the workload and compare before and after on equivalent fixtures. Small mailboxes can miss problems that appear with multiple accounts, different sort orders or pending sync updates.
- Verify each boundary involved in the bug. A UI update, a sync-engine acknowledgement, persistence after restart and process exit each need their own evidence when they matter to the user flow. For a quit hang, capture lifecycle events and sample the process while it is still running.
- Give every test worker the same desktop and profile instructions. Prefer headless Chromium. Launch visible browser windows in the background and keep Electron windows hidden or non-focusable where possible. Use separate synthetic profiles and output directories, leave existing windows and the daily profile untouched, and route test mail through loopback or intercepted delivery.
- Electron stores Jasmine (`--test`) and Playwright (`PLAYWRIGHT=1`) crash reports in `Crashpad` inside the launch profile and keeps them local. For Jasmine, use a temporary home and pass `--config-dir-path` to keep the launch profile temporary too. Playwright supplies a temporary launch profile through its test helper and removes it at teardown.

## Verify and release

- Run the relevant checks on the integrated revision after parallel changes settle. Use a matching packaged baseline when investigating a packaged regression. Run performance measurements serially with tracing off and the same thresholds. Keep failed attempts alongside rerun results.
- Record the revision, executable and profile type for each run. Report focused tests, full suites, packaged smoke and installed smoke separately. State which Git and release actions you completed so the user can tell what is local, pushed or installed.
- For an authorized install, follow the [personal release runbook](personal-release.md). Verify the package and pinned Mailsync, quit the running app normally, preserve the previous bundle for rollback, and smoke-test the installed executable with a synthetic profile.
