---
title: Raise selected-row text contrast in Light, Less is More and Taiga
status: backlog
created_at: 2026-12-25T01:26:16+11:00
---

Selected-row text is below 4.5:1 in Light, Less is More and Taiga. This predates the action markers. The review measured selected subject text at 3.50:1 in Light and 4.06:1 in Taiga. Marker icons pass their 3:1 threshold there.

Dark and Ubuntu are already fixed by capping the lightness of `@list-focused-bg` and raising snippet and date opacity, see [ui-dark variables](../app/internal_packages/ui-dark/styles/ui-variables.less). Applying the cap in the [base variables](../app/static/style/base/ui-variables.less) would also visibly deepen the default blue, so it needs the user's agreement. Taiga sets its own selected colors.
