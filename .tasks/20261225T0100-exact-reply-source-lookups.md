---
title: Use exact reply sources for draft placement and quote rebuilds
status: backlog
created_at: 2026-12-25T01:00:12+11:00
---

At base revision `7e797c441`, `MessageStore._sortItemsForDisplay` inserts a reply draft after the first message that shares its source's `Message-ID` header. `revisedDraftBody` in the MCP server also queries by that header and can rebuild a reply with a different sibling's quote. Cover both flows using same-header messages with distinct local IDs and bodies. Use the draft's exact source pair when present, and handle ambiguous legacy references explicitly.

- [Reply draft placement](../app/src/flux/stores/message-store.ts#L447)
- [MCP quote rebuild](../app/internal_packages/mcp-server/lib/mcp-tools.ts#L796)
