---
title: Fix dragging to resize the list in right-to-left layouts
status: backlog
created_at: 2026-12-25T01:26:16+11:00
---

Resizing the list by dragging misbehaves in right-to-left layouts, for example with the interface in Arabic. `ResizableRegion` always measures from the left edge. The bug predates the action markers (seen at base 7e797c441) and was found while testing their narrow-list layout.

- [ResizableRegion](../app/src/components/resizable-region.tsx#L209)

Done when dragging the handle in right-to-left follows the pointer and keeps the minimum and maximum widths, with left-to-right unchanged.
