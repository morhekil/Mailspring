---
title: Preserve the default signature on the first reply after startup
parent: 20261220T2205-mailmate-workflows
created_at: 2026-12-21T01:22:27+11:00
---

With a fresh synthetic mailbox, opening a thread and replying as soon as the workspace is ready can create a rich-text draft without its default signature. The clean packaged upstream target `caf446392` plus the mailbox fixture and CC/BCC selector (`19dcf478a`) reproduced this, as did the combined replay `66c3bed75`. Both reported default ID `initial`, signature extension absent, and signature absent from the prepared HTML. The proof logs are `/tmp/ms-rehearsal.bDPVwk/signature-activation-stock.log` and `/tmp/ms-rehearsal.bDPVwk/signature-activation-combined.log`.

[DraftStore](../app/src/flux/stores/draft-store.ts#L384) applies the registered composer extensions when it finalizes a draft. The [signature package](../app/internal_packages/composer-signature/lib/main.ts#L19) registers its extension during activation. The reply can reach finalization before that registration.

Reproduce in a fresh test profile by opening a seeded thread and using the ordinary Reply shortcut as soon as the workspace opens. Verify that the draft has the configured signature when Reply becomes available. Cover both the early-reply case and a reply after extension activation.
