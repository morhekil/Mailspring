# Markdown draft storage

Mailspring 2.0.2 (`17058b9f4`) pins [Mailsync 6f548477](https://github.com/Foundry376/Mailspring-Sync/tree/6f54847721ccb28108343489ffc4d2bd736dce63). The engine saves unsent messages in the current profile. An ordinary mail sync leaves the local copy in place. Other clients cannot see that draft.

## Why the source stays outside the message

[Local save](https://github.com/Foundry376/Mailspring-Sync/blob/6f54847721ccb28108343489ffc4d2bd736dce63/MailSync/TaskProcessor.cpp#L1329-L1378) writes the HTML to MessageBody and creates a Drafts placement with UID 0. The [remote phase](https://github.com/Foundry376/Mailspring-Sync/blob/6f54847721ccb28108343489ffc4d2bd736dce63/MailSync/TaskProcessor.cpp#L928-L930) skips draft upload. [Graph](https://github.com/Foundry376/Mailspring-Sync/blob/6f54847721ccb28108343489ffc4d2bd736dce63/MailSync/TaskProcessor.cpp#L2489-L2527) creates its temporary server draft during Send.

Plugin metadata is unsuitable for private source. After Send the engine [copies each metadata value](https://github.com/Foundry376/Mailspring-Sync/blob/6f54847721ccb28108343489ffc4d2bd736dce63/MailSync/TaskProcessor.cpp#L3021-L3051) to a message or thread task. With a signed-in identity, that task [posts the value to the identity service and logs the payload](https://github.com/Foundry376/Mailspring-Sync/blob/6f54847721ccb28108343489ffc4d2bd736dce63/MailSync/TaskProcessor.cpp#L2101-L2122). The loopback run used synthetic data without an identity. It verified local persistence of a probe key. The network behavior comes from the pinned source.

## Reproduce the stock check

From a checkout of the pinned engine, set MAILSYNC_BIN to the absolute path of the stock macOS binary and FORK to this repository. Use Python with PyYAML installed.

```sh
python3 test/run.py test/scenarios/synced-draft-destroy.yaml --server fake:dovecot --keep
python3 test/run.py "$FORK/docs/fork/markdown-local-restart.yaml" --server fake:dovecot --keep
```

The second scenario adapts the upstream destroy scenario. It keeps the local draft while the engine completes a sync pass, restarts on the same database and completes another pass. Run this query on the retained test run's config/edgehill.db.

```sql
SELECT mf.remoteUID, b.value, json_extract(m.data, '$.metadata[0].pluginId')
FROM Message m JOIN MessageFolder mf ON m.id = mf.messageId
JOIN MessageBody b ON b.id = m.id
WHERE m.headerMessageId = 'local-draft-1@example.test';
```

Both scenarios passed on macOS arm64 with the stock binary (SHA-256 `1d2d6d8c40374b4b4fd9ec4825fb06fec1aef96c07ad242a7bf16f92f7fcea53`). The local message count rose from eight to nine. IMAP Drafts stayed at two. The query returned one row with UID 0, the fixture's exact Unicode HTML including its signature and quote, and the probe key. This checks the engine independently of the editor.

## Profile records

The editor saves the exact source, mode and SHA-256 of the complete draft HTML in one JSON file under the profile's `markdown-drafts` directory. A hash of the draft's Message-ID names the file. New drafts use a random UUID. Changing the From account preserves this ID while replacing the database row. The private file contains readable text and inherits the profile's protection.

The session replaces the file atomically before queueing the HTML save. The file and Mailsync's SQLite transaction cannot commit as one unit. If the app stops between them, or the file is missing, damaged or belongs to different HTML, the current database body opens in its ordinary editor. Send always uses that HTML. The checksum covers signatures, quotes and whitespace without normalization.

A signature update saves the existing source with the new signed HTML. A replacement from a different editor, such as a translation, returns to ordinary editing. Receiving a body from the database only checks the stored revision. A later subject edit cannot associate stale source with that body.

A From change flushes pending source before the new account receives its copy. Removing the old account row leaves the record intact. Undo Send, unscheduling and delivery failure retain it for editing. Discard, closing a pristine popout and confirmed delivery remove it.

## Saved HTML from an earlier renderer

The record format does not depend on the renderer. A record whose checksum matches the body loads its source, and the body stays as saved until the text changes. Each edit reuses the editor's parsed document to render the outgoing HTML.

The open session also keeps, in memory only, the source and authored HTML it loaded. When the source returns to that text, the session reuses that HTML and keeps the current signature and quote. Another window saving different source replaces this pair. Nothing about it is written to the profile.

On 2026-12-22, `npm test -- --spec-file-pattern='draft-editing-session'` passed 20 specs, five of them on this behaviour. Send is checked up to the body of the send task.

## Application checks

On the storage patch ending at `6bd8a61bc`, a temporary Node harness loaded the real DraftEditingSession, Message and SyncbackDraftTask. It replaced the app's window and queue dependencies, then passed the serialized save task to the stock engine on loopback. After one background pass, an engine restart and another pass, a fresh Node process loaded the Message row and MessageBody under the same test profile. It recovered the exact source, including indentation, blank lines, trailing spaces, Unicode and the final newline. The draft body matched the rendered HTML including the signature and quote. The serialized save task omitted the private source. This exercised a process restart independently of the desktop UI.

In an interactive macOS session, the following command passed 152 Electron specs including twelve Markdown cases. The specs use a temporary profile for source files and exercise the discard and delivery actions through DraftStore. They stub the queue boundary. The stock check above covers the engine separately.

```sh
npm test -- --config-dir-path "$TEST_PROFILE" --spec-file-pattern="draft-editing-session|draft-store|send-draft-task|draft-factory|send-later|undo-redo-toast|attachment-store"
```

If the profile cannot save new Markdown, the app still queues the HTML. It removes the previous record because different source strings can render to identical HTML. The open session retains the edit and retries the source on the next save, including close. If the failure persists, reopening the draft falls back to HTML. A read-only profile can also prevent removal of the previous record.

A failed rename can leave a temporary source file. The failure handler, discard and confirmed delivery remove temporary files for that Message-ID only. After a crash during a write, an interrupted copy can remain in the private profile until that draft is discarded or sent. Reopen reads only the final JSON record.
