---
title: Strip tracking pixels from a reply made right after startup
created_at: 2026-12-23T00:36:00+11:00
---

[remove-tracking-pixels](../app/internal_packages/remove-tracking-pixels/lib/main.ts) registers a
composer extension whose `prepareNewDraft` strips tracking pixels from a new draft. Its
`package.json` has no `syncInit`, so `PackageManager.activatePackages` activates it 800 ms after the
window starts. A reply or forward finalized before then should keep the pixels in its quoted text.

Found by reading the code at `e166aff1c`; not reproduced. The signature package had the same race.
`playwright/tests/compose-initial-signature.spec.ts` shows how to hold the deferred timer in a test.
