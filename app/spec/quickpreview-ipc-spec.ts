import { EventEmitter } from 'events';
import { App, IpcMain } from 'electron';
import path from 'path';
import { registerQuickpreviewIPCHandlers } from '../src/browser/quickpreview-ipc';

describe('Quick Look thumbnail IPC', () => {
  if (process.platform !== 'darwin') return;

  it('kills only active thumbnail workers when the app quits', () => {
    const app = new EventEmitter();
    const handlers = new Map();
    const ipcMain = {
      handle(channel, handler) {
        handlers.set(channel, handler);
      },
    } as IpcMain;
    const application = global.application;
    const configDirPath = AppEnv.getConfigDirPath();
    global.application = { configDirPath } as typeof application;
    spyOn(require('../src/browser/mailspring-window'), 'isMailspringWindowContents').andReturn(
      true
    );
    const children = [];
    const spawn = spyOn(require('child_process'), 'execFile').andCallFake(
      (_, _args, _options, done) => {
        const child = new EventEmitter();
        const kill = jasmine.createSpy('kill').andCallFake(() => {
          done(new Error('Killed'), '', '');
          child.emit('close');
        });
        children.push({ child, done, kill });
        return Object.assign(child, { kill });
      }
    );

    waitsForPromise(async () => {
      try {
        registerQuickpreviewIPCHandlers(ipcMain, app as unknown as Pick<App, 'once'>);
        const generate = handlers.get('quickpreview:generateQuicklookThumbnail');
        const attachment = path.join(configDirPath, 'files', 'Attachment.pdf');
        const completed = generate({ sender: {} }, attachment, 2);
        const active = generate({ sender: {} }, attachment, 2);
        children[0].done(null, 'produced one thumbnail', 'plugin warning');
        children[0].child.emit('close');
        expect(await completed).toBe(true);

        app.emit('will-quit');
        expect(children[0].kill).not.toHaveBeenCalled();
        expect(children[1].kill).toHaveBeenCalledWith('SIGKILL');
        expect(await active).toBe(false);
        expect(spawn.mostRecentCall.args[2]).toEqual({ timeout: 5000, killSignal: 'SIGKILL' });
      } finally {
        global.application = application;
      }
    });
  });
});
