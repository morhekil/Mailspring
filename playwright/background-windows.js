// Loaded into Electron's main process (electron -r) when MAILSPRING_E2E_BACKGROUND is set,
// so a test run never raises a window or takes keyboard focus from the desktop. Windows stay
// hidden (macOS pulls off-screen windows back onto the display); throttling is off so hidden
// pages still run timers and produce frames.
const { app, BrowserWindow } = require('electron');

app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

for (const method of ['show', 'showInactive', 'focus', 'moveTop']) {
  BrowserWindow.prototype[method] = function () {};
}
app.focus = app.show = () => {};

app.on('browser-window-created', (event, win) => {
  win.webContents.setBackgroundThrottling(false);
});
app.whenReady().then(() => app.dock && app.dock.hide());
