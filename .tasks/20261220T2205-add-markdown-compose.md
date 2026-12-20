---
title: Add Markdown compose
parent: 20261220T2205-mailmate-workflows
created_at: 2026-12-20T22:05:41+11:00
---

## Behavior

Offer Markdown as a compose mode with a source editor and a keyboard-accessible preview toggle. Let the user select Markdown for a fresh draft or set it as the default for new messages and replies. Store the mode with each draft. Existing rich-text and plain-text drafts retain their format even if the default changes. Preserve the existing HTML of quoted replies, forwards, and rich signatures.

## Implementation

1. **Prove the saved representation.** Start with a failing draft reopen spec. Trace [draft change batching](../app/src/flux/stores/draft-change-set.ts), [draft session commits](../app/src/flux/stores/draft-editing-session.ts), [metadata serialization](../app/src/flux/models/model-with-metadata.ts), and [SyncbackDraftTask](../app/src/flux/tasks/syncback-draft-task.ts). Evaluate namespaced draft metadata as the first option for saving the mode and exact source while retaining a normal HTML body. Verify it survives local autosave, server draft sync back to the same installation, close and reopen, app restart, and an account change in the From field. If metadata fails the round trip or would expose source outside ordinary draft storage, use the smallest local draft state that preserves source and mode through those operations. Store it with a stable draft identity and clear it when a draft is discarded or successfully sent. Verify what a stock client sees and whether source follows a draft to another installation before making a cross-device claim.
2. **Add the editing surface.** Extend the mode choice in [ComposerView](../app/internal_packages/composer/lib/composer-view.tsx) and use [DraftFactory](../app/src/flux/stores/draft-factory.ts) for initial mode and reply content. Reuse the native text-input and keyboard-focus patterns. Keep app command routing, paste and drop attachments, read-only sending state, and reply focus intact. Use a textarea that preserves Markdown whitespace. Keep quoted message HTML and signatures outside the Markdown source. Offer mode selection before body content is entered. Preserve existing content when presenting any mode change on a populated draft. Arbitrary HTML-to-Markdown round-tripping is outside the first release.
3. **Render and send through the existing flow.** Reuse a suitable installed parser if the tag has one, otherwise use a maintained Markdown parser with raw HTML disabled and safe URL handling. Define and test the supported syntax and line-break behavior for email. Use the same rendered body for preview and the ordinary HTML payload. Verify the existing draft flush and [SendDraftTask](../app/src/flux/tasks/send-draft-task.ts) always see the latest source, including immediate Send and the normal scheduled-send path. Keep Markdown source out of recipient-visible content. Preserve the standard attachment and recipient handling.
4. **Handle conflicting updates.** Compare the stored source with the saved rendered revision when opening a draft edited by a stock client or another composer window. Preserve the newer body and provide a recoverable mode if the source cannot safely be reused. Add a regression test for the conflict policy. Keep normal send validation and old draft behavior intact.

## Verification

- Unit tests for source round-trip, supported Markdown, literal HTML, unsafe links, and whitespace. Verify formatting and the stored source independently.
- Draft integration tests for reopen, account change, older drafts, external changes, and immediate send. Use the nearby [draft session specs](../app/spec/stores/draft-editing-session-spec.ts) and [pending attachment send specs](../app/spec/stores/draft-store-send-pending-attachments-spec.ts). Wait for observable save or send events.
- In the [compose smoke spec](../playwright/tests/compose.spec.ts), exercise new mail, inline reply, and forward. Include close and reopen, keyboard navigation, preview toggle, inline composer and separate compose window, and a regular file attachment. Verify saved source and the preview HTML.
- Send through a test account and inspect the received message and Sent copy. Verify formatting, quoted content, signature, and attachment. Exercise SMTP and Graph separately if both accounts are available and report which ran.
- Document how to enable Markdown, how drafts reopen, which syntax is supported, and what stock clients receive.
