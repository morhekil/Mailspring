---
title: Verify CRLF paste in the rich composer
status: in-progress
parent: 20261221T0122-initial-reply-signature
created_at: 2026-12-23T18:03:02+11:00
---

The integrated desktop run at e605e7948 found a leading blank block when pasting CRLF text into a new rich draft. Reproduce against 6acbb57da in a hidden synthetic profile with an isolated clipboard. Check the paste location, preserved blank line and signature order.
