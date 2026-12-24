# Message action markers

Mailspring marks an original message **Replied**, **Forwarded** or **Redirected** after you act on it. The markers show in the message list and the reader.

## What gets marked

| Action | Marker on the original |
| --- | --- |
| Reply or Reply All | Replied |
| Forward | Forwarded |
| Forward as Attachment | Forwarded, on each original attached through this action |
| Redirect | Redirected |

The marker appears once the message is sent, including through **Send Later** and **Send and Archive**. A failed send adds nothing. Mailspring marks the exact message you acted on, even if you send from another account. It never guesses from the sender or subject.

Removing a forwarded attachment before you send leaves that original unmarked. So does attaching an `.eml` file by hand. **Edit as New** marks nothing. Redirect sends the original's bytes unchanged.

Markers add up: a message can carry all three, and they stay visible when it is starred or unread. A grouped conversation row shows every action taken on its messages, each once, ignoring drafts.

The markers replace the single replied or forwarded icon that conversation rows used to show when you sent the latest message.

## Appearance

The reader's Reply dropdown shows the same icon beside **Redirect** as the Redirected marker. The marker names and the menu item are translated into Arabic; other languages may show them untranslated.

In the Dark and Ubuntu themes, selected rows use a darker shade of the accent color, with less dimmed snippets and dates, so text and markers stay readable with any system accent. Light, Less is More and Taiga keep their selected colors, where some text has low contrast.

## Sync with the server

Mailspring saves markers on your computer and copies them to the original's IMAP mailbox:

| Marker | IMAP |
| --- | --- |
| Replied | `\Answered` |
| Forwarded | `$Forwarded` |
| Redirected | `$Redirected`, the keyword MailMate uses |

It also reads these from the server, so actions taken in other mail clients show up. Keyword names match in any letter case. After an upgrade, older messages gain their markers as Mailspring rescans each folder.

Mailspring stores a flag only if the mailbox lists it as permanent. It retries a temporarily unavailable server, for up to three attempts in all. If the server can't or won't keep the flag, the marker stays local.

If the original moves during the flag write, Mailspring can try the new location after a regular sync finds it under the same message ID in its local cache. The move uses the same three-attempt limit.

## Limitations

- A local-only marker doesn't reach other devices or mail clients. You lose it if you rebuild Mailspring's local cache or remove the account.
- Markers are never removed. Clearing the flag in another client leaves the marker in Mailspring.
- Moving a message to another account doesn't carry its markers.
- After a move, the server flag may stay unset if the destination appears after the retries finish, or if the message gets a new local ID. A new ID can happen when a message has no usable date.
- A reply or forward saved before the upgrade can mark its original when the draft records the action and its Message-ID identifies one cached, non-draft message in the sending account. Any saved conversation must also match. An ambiguous, missing, or incomplete source leaves the original unmarked.
- `$Redirected` is a client convention. Exchange Server doesn't support client-defined keywords.
- Tests used local loopback mail servers. Gmail, Exchange, Microsoft 365 (including sending through Microsoft Graph), iCloud and other live providers are untested.

## Build and upgrade

Build Mailsync from the commit pinned in the `mailsync` submodule. For macOS, package the universal engine with its ICU data using the [macOS engine build instructions](macos-sync-engine.md).

On first launch, Mailsync upgrades the local database from version 17 to 18 and adds a field for action flags to each message's folder placement. Existing placements start with no saved flags. Mailsync reads the flags from the server as it rescans folders. Keep the previous app and a pre-upgrade profile backup for [rollback](personal-release.md#rehearse-rollback).
