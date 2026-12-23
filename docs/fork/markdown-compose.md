# Markdown compose

New messages, replies and forwards start in Markdown. You write in an editor that shows the formatting in place and shows the Markdown of the text your cursor is in. Before you type, the Markdown button in the composer's bottom toolbar switches between Markdown and rich text; it is highlighted while Markdown is on. There is no separate preview pane or preview setting. Switching an untouched reply to rich text collapses the original message behind three dots. Forwards and inline quotes stay visible.

To start in rich text instead, turn off **Use Markdown for new drafts** in **Preferences → Mail → Composing**. Hold Option or Alt while clicking Compose or Reply to start in plain text. Changing the preference affects new drafts. Saved drafts open in their saved format.

## Writing

The [editor's key list](../../markdown-editor/README.md#keys) covers lists, quotes, formatting shortcuts and undo. The clipboard holds Markdown as plain text. Pasting or dropping a file attaches it. Click the empty space below the message to put the cursor at the end.

Your signature and any quoted message appear in a read-only frame under the editor. When the body has focus, the border surrounds the text, signature and quote together. The inline composer also shows a faint blue outline. High-contrast mode uses the system highlight color to show body focus. Change the signature from the From row. Scroll within the frame to read a long quote. In the reader, the button to expand or collapse a Markdown message's quote appears below the attachments.

When you press **Send**, the message body becomes read-only and hides Markdown markers. The button shows **Attaching…** while files are still being added. If Mailspring cannot prepare the message, you can edit the draft and try again.

## Line breaks and spacing

A single line break is a line break in the sent message, including in hard-wrapped text that you paste. Each blank line you type adds one empty line to the HTML. The signature and quoted message use the reader's typography and spacing in the composer. Mailspring limits the automatic gap before a signature to one blank line in both views. Blank lines you type at the end of the message still count. Attachments follow the body with the reader's spacing. [Known differences](../../markdown-editor/README.md#where-the-email-looks-different) between the editor and the sent message cover tabs, repeated spaces, right-to-left text and link colour.

Each edit updates the draft source and HTML before the key handler returns. The draft session keeps the boundary between authored HTML and the signature or quote when it builds the body. The composer and signature picker reuse that boundary. A body received from outside the edit uses its own boundary.

The renderer reuses HTML from unchanged top-level paragraphs and headings. It renders square-bracket syntax against the current draft's reference definitions on every edit.

The renderer supports paragraphs, headings, emphasis, lists, blockquotes, inline and fenced code, tables, strikethrough and explicit links. Raw HTML and image syntax stay as typed. Links accept HTTP, HTTPS and mailto destinations. [The parser notes](../../markdown-editor/PARSER.md) list the details.

Unindented text after a list item becomes a paragraph. If the next marker uses the expected number and delimiter, numbering resumes below the paragraph in both the editor and the outgoing HTML. [List continuation examples](../../markdown-editor/README.md#how-lists-continue) show which lines belong to an item.

## Drafts saved by the earlier renderer

Earlier versions joined single line breaks into one line and put margins between blocks. Opening such a draft does not rewrite it. Until you change the text, Mailspring saves and sends the existing message text as HTML, even after you change the subject or signature. The same automatic signature spacing applies when sending.

The editor shows your source, so two lines in it can be one line in the saved HTML and in the sent message. The first change to the text renders the whole message again with the current rules.

If you then undo back to the text you opened, Mailspring restores the earlier HTML, with your current signature and quote. This lasts while the draft stays open in that window. After you close and reopen it, or another window saves different text, the newer version is the one that undo restores.

## Saving

Mailspring saves the Markdown source in the local profile, and recipients get ordinary HTML. If the saved body no longer matches the [local Markdown record](markdown-storage.md), Mailspring opens the current body in the ordinary editor. Opening such a draft or changing its subject keeps the saved HTML.

Saved edits in a pop-out appear in the inline draft after the save reaches that window, even when both versions render the same HTML.
