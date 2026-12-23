---
title: Match editor preview spacing to the sent message
status: backlog
priority: high
created_at: 2026-12-23T10:26:38+11:00
---

The editor preview leaves much more space between the reply text and its signature than the same message shows after sending. Screenshots #1 and #3 show the preview and sent message. The Markdown composer renders the generated signature and quote in a separate frame. This task also covers the gap before a quote when there's no signature, the original follow-up to `233ebfe88`.

Make all body whitespace match pixel for pixel when Mailspring renders the preview and the actual sent HTML at the same content width and zoom. Check line height, paragraph and blank-line spacing, list and quote indentation, the gaps around signatures and quoted replies or forwards, and the spacing before attachments. Preserve intentional Markdown blank lines. In an isolated profile, compare rendered screenshots with the quote expanded in both views and include cases with and without a signature.
