# 💌 Mailspring

## Changes in this fork

This fork builds on [Mailspring 2.0.2](https://github.com/Foundry376/Mailspring/tree/2.0.2).

- **[One row per message](docs/fork/folder-messages.md).** Folders and labels show each message separately by default. Inbox and All Inboxes show each message's sender, including mail you sent. Sent shows recipients for mail you sent. The reading pane scrolls to the selected message and highlights it in the full conversation. Press **Enter** on a row to open the conversation in a separate window with that message expanded and highlighted. Popout conversation windows open 1000 pixels wide and the full height of the screen, centered on the display of the main window. Marking mail as read, starring it or moving it affects only the selected messages. To restore grouped rows, turn on **Group messages by conversation in folders** under **Preferences → Mail → Reading**.
- **[Move mail between accounts](docs/fork/move-between-accounts.md).** Drag messages from Sent to Inbox or another folder in the same account. Use **Move to** or drag selected messages onto another account's folder or label. Only other accounts show their sidebar label. Search matches folder and label paths only. Mailspring checks the complete message and attachments in the destination before moving the originals to Trash. Repeat an interrupted move to the same destination to check earlier copies and resume where possible.
- **[Recent move destinations](docs/fork/move-between-accounts.md#recent-destinations).** **Move to** shows up to five eligible destinations from successful moves made with the picker. Press **Down Arrow**, then **Enter**, to reuse the latest eligible destination. Trash and Spam stay in the regular folder list.
- **Starred mail first.** Turn on **Show starred conversations first** under **Preferences → Mail → Reading** to put starred messages or conversations at the top. Each group keeps the folder's date order. Search, Drafts, Starred and Unread keep their own ordering.
- **Overlapping folders and labels.** A combined view shows each conversation once and continues loading pages even when the same conversation belongs to multiple selected folders or labels.
- **All Inboxes updates.** All Inboxes uses indexed reads to load pages of individual messages in date or starred-first order. It keeps recently loaded rows available when you scroll back. The background query process stays ready between reads and stops when its window reloads or closes. Clicks and automatic selection after removal take precedence over pending keyboard navigation in the reading pane. The reading pane combines sync updates for the open conversation and ignores reads superseded by a newer load.
- **Predictable selection after removal.** When you delete, archive or move one message or a whole selection, Mailspring selects the message just above it. If the top message goes, it selects the one that was below it. Mail that arrives at the same moment does not change which message is selected.
- **Find in thread.** The find bar stays open through updates to the conversation you're reading. Moving to another conversation or pressing **Escape** in the search field closes it.
- **Compact Thread List.** This optional plugin fits more mail on screen with 22-pixel rows in the single-line layout.
- **[Markdown composer](docs/fork/markdown-compose.md).** New messages, replies and forwards start in Markdown. Switching an untouched reply to rich text collapses the original message behind three dots. Forwards and inline quotes stay visible. You write in a single pane where formatting appears as you type, with signatures and quoted messages below it and no separate preview. The focus border surrounds the text, signature and quote together. A single line break stays a line break in the sent message. The composer uses the reader's spacing for signatures, quoted messages and attachments. Mailspring adds at most one automatic blank line before the signature in both views. The editor parses each edit once for display and outgoing HTML, reusing inline parsing for unchanged text. The draft session reuses authored prose HTML and the split before its signature or quote. Ten serial [150 KB composer typing runs](docs/fork/markdown-compose-performance.md) met the 50 ms p95 and 100 ms long-task limits. A click places the cursor even while the message is scrolling. The editor reuses caret geometry while checking which panes need to scroll. Pressing **Send** locks the body while Mailspring prepares the message. Mailspring keeps the source locally with unsent drafts and sends HTML; an untouched draft from the earlier renderer keeps its saved HTML. To start in rich text, turn off **Use Markdown for new drafts** under **Preferences → Mail → Composing**.
- **[Standalone Markdown editor](markdown-editor/README.md).** Run the composer's editor in a local browser playground with source and HTML inspectors. Drag from the side margin to select from the start of a line in left-to-right or right-to-left text. Click below the text to place the cursor at the end of the draft. The [150 KB Enter benchmark](markdown-editor/README.md#enter-in-a-long-draft) measures the cost of leaving blank lines visible and in place.
- **Markdown lists and code.** Ordered lists can resume after unindented text when the next marker matches the list's numbering and punctuation. Up and Down leave a list line in one press from its revealed marker. Up from below a fenced code block stops on its trailing blank lines. Enter and Shift+Enter preserve indentation on blank lines inside an open code block in a list item. Chromium exposes the displayed numbers of ordered lists to assistive technology.
- **Composer startup and headers.** The first reply after startup includes the configured default signature. Replies and forwards strip recognized tracking pixels from quoted mail as soon as the workspace opens. The [From field](docs/fork/composer-from.md) keeps both angle brackets beside the address and leaves room between the sender and label in right-to-left layouts.
- **Rich-text paste.** Pasting plain text with Windows line endings preserves every line, including blank lines, at the caret.
- **Edit a sent message as new.** Open a sent message's **More message actions** menu (the vertical dots to the right of the Reply dropdown) and choose **Edit as New**. The composer opens a separate draft with the same sender, recipients, subject, body and attachments. You can edit, send or discard the draft while keeping the original sent message.
- **File sent replies.** By default, Mailspring moves the sent reply to the folder you replied from or applies the original Gmail label. Send and Archive, forwards and new mail keep their usual behavior. Replies stay in Sent when the source is ambiguous, missing, Trash, Spam, Drafts or All Mail. Turn this off under **Preferences → Mail → Composing**.
- **Sending replies.** Opening an inline reply scrolls to the editor and focuses it, even if the draft takes a few seconds to save. A reply to an older message moves to the newest position in the conversation when sending starts and stays there after delivery. It quotes and references the message you replied to.
- **Immediate Send.** The composer keeps the draft and its attachments while Mailsync confirms submission. If submission is lost, try sending from the draft again. If Mailsync restarts during delivery before saving confirmation, Mailspring restores the draft with its attachments and asks you to check Sent before trying again. **Send and Archive** queues the archive after Mailsync confirms submission. See [Interrupted sync tasks](docs/fork/mailsync-task-waits.md).
- **[Redirect a message](docs/fork/redirect-message.md).** Right-click a message row and choose **Redirect**, or open the dropdown beside Reply and choose **Redirect** just below **Forward**. Choose an SMTP account and the new recipients. Redirect preserves the original message, including all headers and attachments. Only the SMTP envelope changes.
- **[Replied, forwarded and redirected markers](docs/fork/action-markers.md).** After a successful Reply, Forward, Forward as Attachment or Redirect, Mailspring marks the original message in the list and the reader. Markers add up, stay visible on starred and unread mail, and combine on grouped conversation rows. Mailspring keeps them locally and syncs IMAP `\Answered`, `$Forwarded` and `$Redirected` where the server supports them. The reader menu shows the Redirected icon beside **Redirect**. The Dark and Ubuntu themes darken selected rows so their text and markers stay readable.
- **Undo Send and scheduled delivery.** The Undo Send timer starts after draft preparation, and the composer waits for the sync engine to confirm that it saved the schedule before closing. If the workspace footer loads during that timer, it still offers **Undo** and **Send now instead**. Unscheduling or rescheduling a draft saves at once, including in a pop-out window. If Mailsync restarts while Mailspring stays open, Mailspring restores unapplied schedule changes and holds delivery of the affected draft until its new schedule is saved. A known process exit settles the account's interrupted waits. The 65-second limit still applies while a running process has yet to acknowledge a change. See [Scheduled delivery](docs/fork/scheduled-delivery.md).
- **[Interrupted sync tasks](docs/fork/mailsync-task-waits.md).** Mailspring holds startup commands until it writes the account and identity to Mailsync. If the process exits before submitting a task, local and remote waits report the loss. After submission, Mailspring checks SQLite for changes that did not receive an acknowledgement. Saved remote work keeps its files and resumes when the account reconnects.
- **Cleaner selection borders.** The highlight around the selected message closes above the **Write a reply** area, which sits below it. Moving through a short message list with the keyboard no longer draws a line under the last row.
- **[Quick Look attachment thumbnails](docs/fork/quick-look-thumbnails.md).** On macOS, Mailspring stops active thumbnail workers when you quit. Thumbnails are enabled by default and can be turned off under **Preferences → Mail → Attachments**.
- **Typing and startup fixes.** Mailspring handles input between batches of startup plugins. Opening a message with many links uses one search for unsubscribe links. Loading unrelated plugin styles leaves the open message intact. Inline replies keep the cursor in place after you enter text with an input method editor (IME). Composer pop-outs can finish loading their styles if another window clears the shared stylesheet cache during startup.
- **[Live custom shortcuts on macOS](docs/fork/keymap-reload.md).** Mailspring picks up consecutive saves to `keymap.json`, including saves that replace the file and edits to a symlink's target, while the app stays open.
- **[Shutdown checks](playwright/TESTING-GUIDE.md#shutdown-on-macos).** Each window finishes its own cleanup before closing. Recent messages between windows have time to reach their destination, measured with a monotonic clock. The startup composer smoke uses the [app's Reload command](playwright/TESTING-GUIDE.md#reloading-an-app-window) so the workspace can finish its unload callbacks. On macOS, Jasmine and Playwright skip Chromium's bounce-tracking database in synthetic profiles.
- **[Manual updates](docs/fork/personal-release.md).** This fork disables the official updater. Build and install a new version to update it.
- **[Local macOS sync engine builds](docs/fork/macos-sync-engine.md).** Build the pinned Release engine with Xcode and verify both architectures link macOS's Tidy library. Loopback smoke covers HTML prefetch, cross-account transfers, Microsoft calendar refreshes and failed listings, and remote search retries after an IMAP NOOP refusal.
- **[Isolated Playwright tests](CONTRIBUTING.md#playwright-tests).** The tests use temporary profiles with synthetic accounts, folders and messages. They can also run against the packaged app. The [macOS visual snapshots](playwright/TESTING-GUIDE.md#visual-snapshots-on-macos) cover two themes and three layouts with an offline HTML email. Playwright and Jasmine keep Electron crash reports in the test launch profile and disable uploads. The [Playwright guide](playwright/TESTING-GUIDE.md#running-tests) includes the strict TypeScript check and test discovery commands.

## About Mailspring

**Mailspring is a new version of Nylas Mail maintained by one of the original authors. It's faster, leaner, and shipping today!** It replaces the JavaScript sync code in Nylas Mail with a new C++ sync engine based on [Mailcore2](https://github.com/MailCore/mailcore2). It uses roughly half the RAM and CPU of Nylas Mail and idles with almost zero "CPU Wakes", which translates to great battery life. It also has an entirely revamped composer and other great new features.

Mailspring's UI is open source (GPLv3) and written in TypeScript with [Electron](https://github.com/atom/electron) and [React](https://facebook.github.io/react/) - it's built on a plugin architecture and was designed to be easy to extend. Check out [CONTRIBUTING.md](https://github.com/Foundry376/Mailspring/blob/master/CONTRIBUTING.md) to get started!

Mailspring's sync engine is spawned by the Electron application and runs locally on your computer. [It is open source (GPLv3) and written in C++ and C.](https://github.com/Foundry376/Mailspring-Sync) For convenience, however, when you set up your development environment, Mailspring uses the latest version of the sync engine we've shipped for your platform so you don't need to pull sources or install its compile-time dependencies.

![Mailspring Screenshot](https://github.com/Foundry376/Mailspring/raw/master/screenshots/hero_graphic_mac%402x.png)

## Features

Mailspring comes packed with powerful features like Unified Inbox, Snooze, Send
Later, Mail Rules, Templates and more. Mailspring Pro, which you can unlock
with a monthly subscription, adds even more features for people who send a ton
of email: link tracking, read receipts, mailbox analytics, contact and company
profiles. **All of these features run in the client - Mailspring does not send
your email credentials to the cloud.** For a full list of features, check out
[getmailspring.com](https://getmailspring.com/).

## Download Mailspring

You can download compiled versions of Mailspring for Windows, Mac OS X, and
Linux (deb, rpm and snap) from
[https://getmailspring.com/download](https://getmailspring.com/download).

## Getting Help

You can find community-based help and discussion with other Mailspring users on our
[Discourse community](https://community.getmailspring.com/).

## Contributing

Mailspring is entirely open-source. Pull requests and contributions are
welcome! There are three ways to contribute: building a plugin, building a
theme, and submitting pull requests to the project itself. When you're getting
started, you may want to join our
[Discourse](https://community.getmailspring.com/) so you can ask questions and
learn from other people doing development.

[![Contributor Covenant](https://img.shields.io/badge/Contributor%20Covenant-v2.0%20adopted-ff69b4.svg)](CODE_OF_CONDUCT.md)

### Running Mailspring from Source

To install all dependencies and run Mailspring from its source code,
run the following commands from the root directory of the Mailspring repository:

```
export npm_config_arch=x64 # If you are on an M1 / Apple Silicon Mac
npm install
npm start
```

You can attach command line parameters by separating them using a double hyphen:

```
npm start -- --help
```

### Building Mailspring

To build Mailspring, you need to run the following command from the root directory
of the Mailspring repository:

```
npm run-script build
```

### Building A Plugin

Plugins lie at the heart of Mailspring and give it its powerful features.
Building your own plugins allows you to integrate the app with other tools,
experiment with new workflows, and more. Follow the [Getting Started
guide](https://Foundry376.github.io/Mailspring/) to write your first plugin in
five minutes.

- To create your own theme, check out the
  [Mailspring-Theme-Starter](https://github.com/Foundry376/Mailspring-Theme-Starter).

- To create your own plugin, check out the
  [Mailspring-Plugin-Starter](https://github.com/Foundry376/Mailspring-Plugin-Starter).

A plugin "store" like the Chrome Web Store is coming soon, and will make it
easy for other users to discover plugins you create. (Right now, users need to
"sideload" the plugins into the app by downloading them and copying them into
place.)

You can share and browse Mailspring Plugins, and discuss plugin development
with other developers, on our
[Discourse](https://community.getmailspring.com/).

### Building a Theme

The Mailspring user interface is styled using CSS, which means it's easy to
modify and extend. Mailspring comes stock with a few beautiful themes, and
there are many more which have been built by community developers. To start
creating a theme, [clone the theme starter](https://github.com/Foundry376/Mailspring-Theme-Starter)!

If you are updating an existing Nylas theme for Mailspring here is a
[step by step tutorial](https://community.getmailspring.com/t/updating-an-n1-nylas-mail-theme-for-mailspring/195).
Notice: as part of the update process you will probably need to [import mailspring base variables](https://github.com/Foundry376/Mailspring/issues/326#issuecomment-343757775).

You can share and browse Mailspring Themes, and discuss theme development with other developers, on our [Discourse](https://community.getmailspring.com/).

### Localizing / Translating

Mailspring (1.5.0 and above) supports localization. If you're a fluent speaker of
another language, we'd love your help improving translations. Check out the
[LOCALIZATION](https://github.com/Foundry376/Mailspring/blob/master/LOCALIZATION.md)
guide for more information. You can discuss localization and translation with
other developers on our [Discourse](https://community.getmailspring.com/).

### Contributing to Mailspring Core

Pull requests are always welcome - check out
[CONTRIBUTING](https://github.com/Foundry376/Mailspring/blob/master/CONTRIBUTING.md)
for more information about setting up the development environment, running
tests locally, and submitting pull requests.
