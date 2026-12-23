# Build and verify the pinned macOS sync engine

Run from the app checkout with the pinned `mailsync` commit available in the local submodule. The build regenerates libetpan headers and writes the executable and ICU data to `../app`, so use a temporary clone with its own sibling `app` directory. Select Xcode for this command and exclude Homebrew paths and inherited compiler and linker search settings.

```sh
engine_pin=$(git rev-parse HEAD:mailsync)
work=$(mktemp -d /tmp/mailspring-engine.XXXXXX)
mkdir -p "$work/app" "$work/home"
git clone --shared --no-checkout "$PWD/mailsync" "$work/mailsync"
git -C "$work/mailsync" switch --detach "$engine_pin"

env -u LIBRARY_PATH -u CPATH -u C_INCLUDE_PATH -u CPLUS_INCLUDE_PATH \
  -u LDFLAGS -u CPPFLAGS -u CFLAGS -u CXXFLAGS -u DYLD_LIBRARY_PATH \
  DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  xcodebuild -project "$work/mailsync/MailSync.xcodeproj" -scheme mailsync \
  -configuration Release -destination 'generic/platform=macOS' \
  -derivedDataPath "$work/DerivedData" ONLY_ACTIVE_ARCH=NO \
  'ARCHS=arm64 x86_64' CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM= \
  > "$work/build.log" 2>&1

lipo -archs "$work/app/mailsync"
otool -arch all -L "$work/app/mailsync"
codesign --verify --strict "$work/app/mailsync"
```

Check that both `arm64` and `x86_64` list `/usr/lib/libtidy.A.dylib`. Keep the generated `icu-tzdata` beside the binary when running it.

## Loopback smoke

The Jasmine transfer spec stubs the task queue, and the Playwright transfer smoke intercepts engine tasks in the renderer. The engine transfer suite uses older mail for MIME readback, while the baseline initial-sync scenario puts HTML and the attachment in different messages. Use an additional recent inbox message with both parts to check automatic prefetch. See [the Jasmine spec](../../app/spec/services/move-between-accounts-spec.ts#L50-L64) and [the Playwright spec](../../playwright/tests/move-between-accounts.spec.ts#L31-L51).

Save this harness scenario as `$work/recent-html-prefetch.yaml`. It checks that initial sync stores the HTML, caches the attachment, and indexes a phrase that only appears in the body.

```yaml
name: recent-html-prefetch
description: Initial sync caches an ordinary recent HTML message and its attachment.
servers:
  - {fake: dovecot}
mailboxes:
  INBOX:
    messages:
      count: 1
      html: true
      body: Agenda for Monday
      subject: Quarterly update
      message_id: '<quarterly-update@example.test>'
      attachment: [notes.txt, 'Synthetic meeting notes']
steps:
  - wait: quiescent
expect:
  bodies:
    INBOX:
      quarterly-update@example.test: {contains: ['<p>Agenda for Monday</p>']}
  files: {INBOX: {1: true}}
  local_search:
    '"Agenda for Monday"': [Quarterly update]
  running: true
```

With the engine's `test/requirements.txt` installed in a Python virtual environment, run these commands using that environment's interpreter. The harness creates synthetic engine profiles and uses loopback IMAP.

```sh
cd "$work/mailsync"
export HOME="$work/home" MAILSYNC_BIN="$work/app/mailsync" HARNESS_SERVERS=fake
HARNESS_RUNS_DIR="$work/prefetch" python test/run.py "$work/recent-html-prefetch.yaml" --keep
HARNESS_RUNS_DIR="$work/initial-sync" python test/run.py test/scenarios/baseline-initial-sync.yaml --keep
python -m pytest test/test_mail_transfer.py --servers fake -n 0 --basetemp "$work/transfer-profiles"
```

Verified with app `adbdc5e02`, engine `4b0662f61`, macOS 26.6.2, and Xcode 27.3 (27C47). Both slices linked the same system library as the reference executable. On arm64, the recent HTML and baseline initial-sync scenarios passed, along with all seven transfer cases covering folder and Gmail label placement, MIME readback, and interrupted imports.

## Microsoft calendar refresh smoke

From the engine checkout, run the focused scenario with the same synthetic home and Release executable as above.

```sh
HOME="$work/home" HARNESS_RUNS_DIR="$work/calendar-refresh" \
  python test/run.py test/scenarios/graph-calendars-refresh-requested-during-pass.yaml \
  --mailsync "$work/app/mailsync" --keep
```

The loopback Graph server records the first calendar listing and delays its reply. The harness sends the second refresh after observing that request, waits for the engine to handle the command, and checks that no pass has completed yet. It then checks for exactly three completed passes – two manual and one periodic – and verifies that the engine is still running. Commands sent before the first pass starts can share that pass.

```sh
HOME="$work/home" HARNESS_RUNS_DIR="$work/calendar-listing" \
  python test/run.py test/scenarios/graph-calendars-listing-fails.yaml \
  --mailsync "$work/app/mailsync" --keep
```

The listing test waits for Mailsync to reject each response before sending the next refresh. It exercises a malformed HTTP 200 response, an HTTP 500 response, and an empty collection. It checks that all three failed listings preserve both calendars and emit no calendar removal deltas.

## Remote search retry smoke

```sh
HOME="$work/home" HARNESS_RUNS_DIR="$work/search-retry" \
  python test/run.py test/scenarios/search-remote-noop-refused.yaml \
  --mailsync "$work/app/mailsync" --keep
```

The first search selects the inbox on the search connection. The loopback IMAP server rejects the NOOP that precedes the second search on that connection. Mailsync retries on a fresh connection. After receiving the second result, the harness cancels the finished search and waits for the acknowledgement to flush the log. It checks that both searches found two matches and that Mailsync logged exactly one retry.
