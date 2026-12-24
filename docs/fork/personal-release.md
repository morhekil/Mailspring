# Build and update the personal macOS release

The personal app disables the official updater in its bundled manifest. Rebuild from a verified upstream stable tag to install a new version.

## Build

Run from a clean, committed release checkout on the architecture you plan to use. Use Node 24 for 2.0.2. Initialize the Mailsync submodule before installing dependencies so postinstall skips the upstream binary download. Build the pinned engine using the [macOS engine instructions](macos-sync-engine.md) and copy the resulting `mailsync` executable and `icu-tzdata/` directory into `app/` before running the tests. Packaging embeds the source commit in the app version.

```sh
node --version
git status --short
git rev-parse HEAD
git ls-tree HEAD mailsync
git submodule update --init --recursive
npm ci
# Build and copy the pinned engine and ICU data before running the checks.
npm run lint:check
npm run typecheck
npm test
npm run test:e2e -- thread-list.spec.ts compose.spec.ts
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun actool --version
env -u SIGN_BUILD -u APPLE_ID \
  DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer npm run build
```

The macOS workflow uses `actool` from Xcode 26 or later for the Icon Composer asset. Xcode must have a reviewed and accepted license. For a local test build on a Mac with Command Line Tools available and Xcode unavailable, use the tracked `.icns` from a disposable build worktree. Keep the temporary move and its cleanup in the same shell.

```sh
(
  set -e
  icon_work=$(mktemp -d)
  icon_directory=app/build/resources/mac/mailspring.icon
  mv "$icon_directory" "$icon_work/mailspring.icon"
  trap 'mv "$icon_work/mailspring.icon" "$icon_directory"; rmdir "$icon_work"' EXIT
  env -u SIGN_BUILD -u APPLE_ID npm run build
)
git status --short
```

Both local builds use Electron's linker ad hoc signatures. The `.icns` build skips the Icon Composer asset catalog. For an app you intend to distribute, use your own signing, provisioning and notarization credentials with the [macOS build workflow](../../.github/workflows/build-macos.yaml).

## Verify the artifact

Run from the same release checkout. Set `arch=x64` for an Intel artifact. Use a desktop terminal on the Mac so Electron can register with the macOS graphical session.

```sh
arch=arm64
app_bundle="$PWD/app/dist/Mailspring-darwin-$arch/Mailspring.app"
app_executable="$app_bundle/Contents/MacOS/Mailspring"
test_profile=$(mktemp -d)
"$app_executable" --config-dir-path "$test_profile"
```

Choose **Not Now** if Mailspring offers to move the test app to Applications. Verify the process points to `$app_executable` and uses `$test_profile`. Use a synthetic account backed by a loopback IMAP and SMTP server to verify folders, Mailsync startup, credential retrieval after relaunch, and delivery. Record the received Message-ID and Sent copy without including credentials or message contents.

Run the renderer checks against the same built executable. The fixture creates separate temporary profiles and uses a local synthetic mailbox. Use the loopback transport to verify delivery.

For upgrades, also launch with an isolated test profile seeded with the previous app's `compile-cache/less` directory. Confirm the main window and composer render after Mailspring refreshes the cached styles.

```sh
MAILSPRING_E2E_EXECUTABLE="$app_executable" npm run test:e2e -- \
  app-launch.spec.ts thread-list.spec.ts compose.spec.ts
shasum -a 256 app/dist/Mailspring.zip \
  app/mailsync "$app_bundle/Contents/Resources/app.asar.unpacked/mailsync"
```

Include the focused starred-first and Markdown Playwright specs when those patches are present. Check the update menu and General preferences in the personal artifact. The check and install commands should also leave the updater unavailable when invoked directly.

Archive the app or ZIP with its checksum, exact Git SHA, upstream tag and Mailsync pin. Record the tests, signing method and backup location. Use the full source commit from the build record as `built_commit` when you tag the verified artifact. See the [2.0.2 verification record](2.0.2-verification.md).

```sh
git tag -a -m 'Personal Mailspring 2.0.2' personal-v2.0.2 "$built_commit"
git push origin personal-v2.0.2
```

## Replay on a new upstream release

Check the latest stable release's tag against Foundry376's Releases page. `upstream-master` tracks Foundry376's development branch. Replay your maintained `master` onto the new stable tag so later test and documentation fixes carry forward. Each personal release tag points to the exact commit used to build its artifact.

```sh
git fetch upstream --tags
old_base=2.0.2
old_personal=master
new_base=NEW_UPSTREAM_TAG
git worktree add -b "candidate/$new_base" "../Mailspring-$new_base" "$old_personal"
cd "../Mailspring-$new_base"
git rebase --onto "$new_base" "$old_base"
git range-diff "$old_base..$old_personal" "$new_base..HEAD"
```

Rehearse starred-first and Markdown independently in disposable worktrees at the same `new_base`. Cherry-pick any shared baseline fixes and the commits in only the feature under test. Verify each separately, then build and test the combined patch stack including the updater change. When using an unreleased upstream commit for rehearsal, record its exact SHA and retain the stable release for daily use.

After verification, tag the built commit. From the clean main checkout on `master`, move it to the verified candidate with `git reset --keep candidate/<upstream-tag>`, substituting the upstream tag. Remove the candidate worktree and branch once `master` points to the verified candidate. Use the new upstream tag as `old_base` for the next replay.

## Rehearse rollback

Quit the app that owns the profile before making a backup. Keep the previous executable and the entire profile snapshot from before the upgrade, including the database and config. The credentials in the config depend on the Mac's keychain and the app's identity.

On the same Mac, replace the variables below with an isolated source profile and the previous artifact. This example restores into a fresh directory.

```sh
backup_dir=$(mktemp -d)
restore_dir=$(mktemp -d)
ditto "$source_test_profile" "$backup_dir"
ditto "$backup_dir" "$restore_dir"
"$previous_app_executable" --config-dir-path "$restore_dir"
```

Confirm the previous artifact opens the restored profile, starts Mailsync, retrieves its saved test credentials and receives mail. Retain the untouched backup until the new release has passed the same checks.
