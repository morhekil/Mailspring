---
title: Make date and time specs deterministic across hosts
status: in-progress
parent: 20261220T2205-verify-upstream-baseline
created_at: 2026-12-21T00:20:06+11:00
---

Stock 2.0.2 (`17058b9f4`) reports date and time failures in Electron Jasmine on this Sydney Mac. For example, `thread-snooze/specs/snoozed-until-message-spec.ts` expects `Dec 7, 3:04 PM`, and the host produces `7 Dec, 15:04`. Date utilities, DatePicker and calendar event specs also report failures. The stock output is in `/private/tmp/mailspring-stock-2.0.2.SFuTWg/jasmine-aqua.log`.

Reproduce with a focused stock test, trace each failure to its actual locale, clock or time zone dependency, and fix the shared test setup where appropriate. Preserve the app's locale behavior and the tests' coverage. Run the focused checks and the full suite with an isolated profile. Keep the fix in a commit separate from the fork features.
