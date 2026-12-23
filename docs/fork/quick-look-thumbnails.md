# Quick Look attachment thumbnails

On macOS, the main process runs Quick Look for eligible cached attachments. Each worker gets up to five seconds to produce a thumbnail. The main process stops any workers still running when Electron reaches `will-quit`, after the windows have closed. This lets thumbnail work end even after the renderer that requested it is gone.

The [quit smoke](../../playwright/tests/quicklook-quit.spec.ts) opens a synthetic message with an extensionless cached attachment. It pauses the real `qlmanage` child to keep it active while Playwright requests an ordinary quit. It checks the Electron exit code, the worker's disappearance and closure of Electron's process pipes. Run it from source on macOS with `MAILSPRING_E2E_BACKGROUND=1 npm run test:e2e -- quicklook-quit`.
