---
title: Check spacing around generated Markdown content
status: backlog
created_at: 2026-12-23T10:26:38+11:00
---

Follow-up to the sent-signature spacing fix (233ebfe88).

The Markdown composer renders the generated suffix from the draft body in its own frame. Check the gap before the signature in this frame, and check the gap before a forwarded or replied-to quote when no signature is present. Reproduce in an isolated profile and compare what appears in the composer with the outgoing HTML. Preserve blank lines entered in Markdown.
