---
title: Keep the From address closing bracket beside the address in RTL
priority: low
parent: 20261223T0001-rtl-from-label-overlaps-address
created_at: 2026-12-23T00:42:45+11:00
---

In an Arabic composer, the From address still displays its closing angle bracket away from the end
of the email address. This remained visible during the follow-up to the From label overlap fix.
The hidden Electron run passed all four English and Arabic cases for the gap between the label and
sender. Those assertions measure the field geometry and do not cover character order inside the
sender text. See the [From field smoke test](../playwright/tests/compose-from-field-rtl.spec.ts).

Inspect the sender text in an Arabic inline reply with a Latin email address. Keep both brackets
with the address and preserve the space between the From label and sender in English and Arabic.
Check the plain sender and the alias dropdown.
