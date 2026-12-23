# Reloading custom shortcuts on macOS

Mailspring checks the profile's `keymap.json` for changes every 250 ms on
macOS. The check follows a symlink to its target, so an editor can save by
writing the file in place or replacing it. Each check reads the current file
when its metadata changes. Saves between checks can collapse into one reload.
The shortcut editor and open windows use the same reload path.

## Reproduction and coverage

On `47dfc871d`, Electron 45.6.1 (Node 24.23.0) on macOS 26.6.2 missed two
of seven atomic saves to a regular keymap. A separate profile with
`keymap.json` symlinked to a file outside the profile missed one of two
in-place target edits and two of seven atomic target saves. The 15-second
warm-up, successful in-place control and later replacements put the regular
file failures within one running session. The renderer still held an older
binding at the end of the three-second observation window for each miss.

The [directory watcher specs](../../app/spec/keymap-manager-spec.ts#L233)
inject a directory event after each write. They cover event handling and
assumed delivery. The [keyboard input spec](../../app/spec/keymap-input-integration-spec.ts#L7)
loads a static template. The [folder shortcut smoke](../../playwright/tests/go-to-shortcuts.spec.ts#L19)
presses Gmail's built-in bindings with the same keymap throughout.

The macOS Jasmine cases suppress directory events and verify two successive
atomic replacements for each file layout. Before the change, both cases
held the initial bindings. The development Electron smoke edits each file
from outside the app, keeps both profiles open for their full edit sequence
and checks the selected sidebar folder. After each reload, it starts in Sent,
checks that the previous chord leaves Sent selected, and presses the new chord
to select Inbox.

Both profiles passed the matched smoke with the file checks in place. All
18 saves updated the binding within 282 ms in the smoke's samples, and the
new chord opened Inbox after every save. The profiles used hidden,
non-focusable windows, intercepted sync and local crash reports.
