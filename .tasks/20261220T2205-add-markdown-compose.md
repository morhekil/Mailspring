---
title: Add Markdown compose
status: in-progress
parent: 20261220T2205-mailmate-workflows
created_at: 2026-12-20T22:05:41+11:00
---

## Behavior

Offer Markdown as a compose mode with a source editor and a keyboard-accessible preview toggle. Let the user select Markdown for a fresh draft or set it as the default for new messages and replies. Store the mode with each draft. Existing rich-text and plain-text drafts retain their format even if the default changes. Preserve the existing HTML of quoted replies, forwards, and rich signatures.

## 1. Prove storage before building the editor

Start with a failing [draft reopen spec](../app/spec/stores/draft-editing-session-spec.ts). Use synthetic source with indentation, Unicode, blank lines, trailing spaces and a final newline. Assert exact string equality independently of rendered formatting.

- Trace [draft changes](../app/src/flux/stores/draft-change-set.ts#L49), [session commits](../app/src/flux/stores/draft-editing-session.ts#L528) and [SyncbackDraftTask](../app/src/flux/tasks/syncback-draft-task.ts). Save mode, source and a checksum of the final draft HTML together with the normal sendable HTML body. Use the existing save cycle.
- Evaluate namespaced [plugin metadata](../app/src/flux/models/model-with-metadata.ts#L4) first. It is described as cloud-persisted. Verify where the pinned engine actually stores and transmits it using synthetic data. If privacy or durability is uncertain, keep the source record local to the profile, keyed by a stable draft identity. [Changing From accounts](../app/src/flux/stores/draft-editing-session.ts#L433) replaces the draft ID and retains headerMessageId. Verify that deleting the old copy does not clear the new record.
- Prove recovery after autosave, close and reopen, an ordinary background sync on this installation, restart and From account change. Unsent drafts stay in the local profile with the pinned engine. Keep source through Undo Send, failed delivery and unscheduling. Remove the record on discard or confirmed delivery.
- Record the storage choice and evidence before continuing. Keep the stock engine. No source transfer between installations is required.

### Safeguard on reopen

Compare the stored checksum with the current draft HTML before initializing the editor. Use the same representation at save and reopen, including the signature and quote. Update the checksum when the fork saves a legitimate body change, including a signature change. Never refresh it merely because a body arrived from sync.

If the source or checksum is missing or the checksum differs, open the current body in its ordinary editor. Opening alone must leave the body untouched. Never regenerate or send HTML from the stale source. Preserve the usual behavior for existing plain-text and rich-text drafts. No prompt, merge, version history, recovery screen or concurrent editing support.

Test a mismatch by replacing the stored HTML in a fixture while retaining the old source record. Assert the current body survives reopen and Send. No second client is needed. Verify normal sync, rich signatures and quoted replies still reopen in Markdown. Start with an exact HTML comparison by checksum. Only normalize a specific provider rewrite if reproduced in the round-trip test and covered by a fixture.

## 2. Edit and preview

- Extend [ComposerView](../app/internal_packages/composer/lib/composer-view.tsx) and [DraftFactory](../app/src/flux/stores/draft-factory.ts). Allow mode selection before the author enters content. Keep populated drafts in their existing mode. Generated signatures and quotes do not count as authored text.
- Use a native monospace textarea. Preserve whitespace, focus, keyboard commands, attachment paste and drop, and read-only state while sending. Provide a keyboard-accessible preview toggle that returns focus to the source. Keep [signatures](../app/internal_packages/composer-signature/lib/signature-composer-dropdown.tsx#L61) and quoted HTML outside the source and include each exactly once.
- Reuse a suitable installed parser or add a maintained parser with raw HTML disabled and safe URL handling. Test paragraphs, line breaks, emphasis, lists, links, code, blockquotes, literal HTML and unsafe URLs. Document the supported syntax. Preview and save the same rendered body before normal send transformations.

## 3. Verify delivery

Keep the saved HTML ready to send without a mounted editor. [Send Later](../app/internal_packages/send-later/lib/main.ts#L50) opens a session and dispatches Send. Preserve [SendDraftTask](../app/src/flux/tasks/send-draft-task.ts#L15) validation, extension transforms, per-recipient handling and attachments.

- Cover immediate Send after the last keystroke, [pending uploads](../app/spec/stores/draft-store-send-pending-attachments-spec.ts), Undo Send, failure and retry, unscheduling, and scheduled delivery after restart with the composer closed. Wait for observable save and delivery events. Confirm the final edit arrives exactly once.
- Extend [compose smoke tests](../playwright/tests/compose.spec.ts) for new mail, inline reply, forward, pop-out, keyboard preview, reopen, signature and account changes, and a regular attachment. Verify source, preview and saved HTML independently.
- Inspect received MIME and the Sent copy using a test account. Check formatting, quote, signature and attachment. Confirm no private source record leaks into headers, body parts or attachments. Exercise SMTP and Graph separately when available and record unverified paths.
- Document enabling Markdown, defaults, syntax, reopening, the HTML fallback and what recipients see. Editing a shared draft across clients is unsupported.
