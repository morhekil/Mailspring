import fs from 'fs';
import os from 'os';
import path from 'path';
import { setTimeout as delay } from 'timers/promises';
import mousetrap from 'mousetrap';
import KeymapManager, { isCharacterKeyShortcut } from '../src/keymap-manager';

describe('KeymapManager', function () {
  const resourcePath = AppEnv.getLoadSettings().resourcePath;
  const keymapsDir = path.join(resourcePath, 'keymaps');
  let manager: KeymapManager;
  let trap: InstanceType<typeof mousetrap>;

  beforeEach(function () {
    // Isolate registrations from AppEnv.keymaps while retaining Mailspring's real
    // stopCallback: a bare mousetrap.bind would steal the app's global bindings.
    trap = new mousetrap(document.body);
    spyOn(mousetrap, 'bind').andCallFake((keys, callback) => trap.bind(keys, callback));
    manager = new KeymapManager({ configDirPath: resourcePath, resourcePath });
  });

  afterEach(function () {
    trap.reset();
  });

  if (process.platform !== 'darwin') {
    it('dispatches both mod and ctrl commands before propagation stops on Windows', function () {
      spyOn(AppEnv.commands, 'dispatch');
      manager.loadKeymap(path.join(keymapsDir, 'base.json'), { layer: 'base' });
      manager.loadKeymap(path.join(keymapsDir, 'templates', 'Outlook.json'), {
        layer: 'template',
      });

      const event = new KeyboardEvent('keydown', { key: 'u', ctrlKey: true });
      Object.defineProperty(event, 'target', { value: document.body });
      trap.handleKey('u', ['ctrl'], event);
      expect(AppEnv.commands.dispatch).toHaveBeenCalledWith('contenteditable:underline');
      expect(AppEnv.commands.dispatch).toHaveBeenCalledWith('core:mark-as-unread');
    });
  }

  it('replaces base bindings for the commands a template defines', function () {
    manager.loadKeymap(path.join(keymapsDir, 'base.json'), { layer: 'base' });
    manager.loadKeymap(path.join(keymapsDir, 'templates', 'Outlook.json'), { layer: 'template' });

    expect(manager.getBindingsForCommand('application:quit')).toEqual(['command+q', 'alt+f4']);
    expect(manager.getBindingsForCommand('core:focus-item')).toEqual(['enter', 'ctrl+o']);
    expect(manager.getBindingsForCommand('core:copy')).toEqual(['mod+c']);
    expect((manager as any)._commandsCache['ctrl+q']).toEqual(['core:mark-as-read']);
    expect((manager as any)._commandsCache['ctrl+o']).toEqual(['core:focus-item']);

    // The base keymap binds underline to mod+u, which only collides with Outlook's
    // ctrl+u on platforms where mod resolves to ctrl.
    if (process.platform === 'darwin') {
      expect((manager as any)._commandsCache['command+u']).toEqual(['contenteditable:underline']);
      expect((manager as any)._commandsCache['ctrl+u']).toEqual(['core:mark-as-unread']);
    } else {
      expect((manager as any)._commandsCache['ctrl+u']).toEqual([
        'contenteditable:underline',
        'core:mark-as-unread',
      ]);
    }
  });

  it('keeps base arrow-key navigation when a template rebinds the same commands', function () {
    manager.loadKeymap(path.join(keymapsDir, 'base.json'), { layer: 'base' });
    manager.loadKeymap(path.join(keymapsDir, 'templates', 'Gmail.json'), { layer: 'template' });

    expect(manager.getBindingsForCommand('core:previous-item')).toEqual(['up', 'k']);
    expect(manager.getBindingsForCommand('core:next-item')).toEqual(['down', 'j']);
    expect((manager as any)._commandsCache['down']).toEqual(['core:next-item']);
    expect((manager as any)._commandsCache['j']).toEqual(['core:next-item']);
  });

  it('adds package keymaps on top of a template even when they were loaded first', function () {
    // In the main window, packages activate (and load their keymaps) before
    // loadKeymaps() runs, and a template chosen in Preferences loads last of all.
    manager.loadKeymap(
      path.join(resourcePath, 'internal_packages', 'composer', 'keymaps', 'composer.json')
    );
    manager.loadKeymap(path.join(keymapsDir, 'base.json'), { layer: 'base' });
    manager.loadKeymap(path.join(keymapsDir, 'templates', 'Outlook.json'), { layer: 'template' });

    expect(manager.getBindingsForCommand('composer:send-message')).toEqual(['alt+s', 'mod+enter']);
    expect(manager.getBindingsForCommand('composer:focus-to')).toEqual(['mod+shift+t']);
  });

  // Mousetrap names a key by its keyCode, so these press the physical keys: the = key (+ when
  // shifted, and the + key itself on many non-US layouts) and the numpad's + and -.
  describe('zoom keys', function () {
    const press = (keyCode: number, { shiftKey = false, withMod = true } = {}) => {
      const mod = process.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true };
      const event = new KeyboardEvent('keydown', {
        ...(withMod ? mod : {}),
        shiftKey,
        bubbles: true,
      });
      Object.defineProperty(event, 'which', { value: keyCode });
      Object.defineProperty(event, 'keyCode', { value: keyCode });
      document.body.dispatchEvent(event);
    };

    beforeEach(function () {
      spyOn(AppEnv.commands, 'dispatch');
      manager.loadKeymap(path.join(keymapsDir, 'base.json'), { layer: 'base' });
    });

    it('zooms in with mod and the = key, shifted or not, or the numpad +', function () {
      press(187);
      press(187, { shiftKey: true });
      press(107);
      const calls = (AppEnv.commands.dispatch as jasmine.Spy).argsForCall;
      expect(calls.filter(([command]) => command === 'window:zoom-in').length).toBe(3);
    });

    it('zooms out with mod and the - key or the numpad -', function () {
      press(189);
      press(109);
      const calls = (AppEnv.commands.dispatch as jasmine.Spy).argsForCall;
      expect(calls.filter(([command]) => command === 'window:zoom-out').length).toBe(2);
    });

    it('does not zoom on + or - without mod', function () {
      press(187, { shiftKey: true, withMod: false });
      press(107, { withMod: false });
      press(109, { withMod: false });
      const calls = (AppEnv.commands.dispatch as jasmine.Spy).argsForCall;
      expect(calls.filter(([command]) => command.startsWith('window:zoom'))).toEqual([]);
    });
  });

  describe('with a user keymap', function () {
    let configDirPath: string;

    beforeEach(function () {
      configDirPath = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-spec-'));
      spyOn(fs, 'watch').andReturn({ on: () => {} } as any);
      spyOn(fs, 'watchFile');
      spyOn(AppEnv.config, 'observe').andCallFake((key, callback) => {
        callback('Gmail');
        return { dispose: () => {} };
      });
    });
    afterEach(function () {
      fs.rmSync(configDirPath, { recursive: true, force: true });
    });

    const loadWithUserKeymap = (userKeymap: object) => {
      fs.writeFileSync(path.join(configDirPath, 'keymap.json'), JSON.stringify(userKeymap));
      const user = new KeymapManager({ configDirPath, resourcePath });
      user.loadKeymaps();
      return user;
    };

    it('unbinds a command the user keymap lists with no keys', function () {
      const user = loadWithUserKeymap({ 'core:archive-item': [] });
      expect(user.getBindingsForCommand('core:archive-item')).toEqual([]);
      expect((user as any)._commandsCache['e']).toBe(undefined);
    });

    it('drops the custom keys once keymap.json is blank, and keeps them while it is broken', function () {
      const user = loadWithUserKeymap({ 'core:archive-item': ['y'] });
      const keymapPath = path.join(configDirPath, 'keymap.json');
      const reloaded = jasmine.createSpy('reloaded');
      user.onDidReloadKeymap(reloaded);
      spyOn(console, 'error');

      fs.writeFileSync(keymapPath, '{ not json');
      user.userKeymap.load();
      expect(user.getBindingsForCommand('core:archive-item')).toEqual(['y']);
      expect(reloaded).toHaveBeenCalled();

      fs.writeFileSync(keymapPath, ' \n');
      user.userKeymap.load();
      expect(user.getBindingsForCommand('core:archive-item')).toEqual(['e']);
    });

    it('drops the custom keys once keymap.json is deleted, and tells the page', function () {
      const user = loadWithUserKeymap({ 'core:archive-item': ['y'] });
      const reloaded = jasmine.createSpy('reloaded');
      user.onDidReloadKeymap(reloaded);
      fs.rmSync(path.join(configDirPath, 'keymap.json'));
      user.userKeymap.load();
      expect(user.getBindingsForCommand('core:archive-item')).toEqual(['e']);
      expect(reloaded).toHaveBeenCalled();
    });

    it('replaces the template keys of a command the user keymap lists', function () {
      const user = loadWithUserKeymap({ 'core:archive-item': ['y', 'mod+e'] });
      expect(user.getBindingsForCommand('core:archive-item')).toEqual(['y', 'mod+e']);
    });

    describe('with single-key shortcuts turned off', function () {
      afterEach(function () {
        AppEnv.config.set('core.keymapSingleKeys', true);
      });

      // Mousetrap binds a plain key to keypress, so that is the event pressed here.
      const pressE = () => {
        const event = new KeyboardEvent('keypress', { key: 'e' });
        Object.defineProperty(event, 'target', { value: document.body });
        trap.handleKey('e', [], event);
      };

      it('runs a plain key while they are on', function () {
        spyOn(AppEnv.commands, 'dispatch');
        loadWithUserKeymap({});
        pressE();
        expect(AppEnv.commands.dispatch).toHaveBeenCalledWith('core:archive-item');
      });

      it('runs no command from a key typed without Ctrl, Alt or Cmd, and keeps the rest', function () {
        spyOn(AppEnv.commands, 'dispatch');
        AppEnv.config.set('core.keymapSingleKeys', false);
        const user = loadWithUserKeymap({});
        expect(user.getActiveBindingsForAllCommands()['core:archive-item']).toEqual([]);
        expect(user.getActiveBindingsForAllCommands()['application:new-message']).toEqual([
          'mod+n',
        ]);
        expect(user.getBindingsForCommand('core:archive-item')).toEqual(['e']);
        pressE();
        expect(AppEnv.commands.dispatch).not.toHaveBeenCalledWith('core:archive-item');
      });

      it('takes effect as soon as the setting changes', function () {
        const user = loadWithUserKeymap({});
        expect(user.getActiveBindingsForAllCommands()['core:archive-item']).toEqual(['e']);
        AppEnv.config.set('core.keymapSingleKeys', false);
        expect(user.getActiveBindingsForAllCommands()['core:archive-item']).toEqual([]);
      });
    });

    describe('when the directory watcher receives file changes', function () {
      if (process.platform === 'darwin') return;

      const archiveCommand = 'core:archive-item';
      const keymapWith = (key: string) => ({ [archiveCommand]: [key] });
      let keymapPath: string;
      let notifyFileChanged: (filePath: string, eventType: 'rename' | 'change') => void;

      beforeEach(function () {
        keymapPath = path.join(configDirPath, 'keymap.json');
        const watchers = new Map<string, (eventType: string, filename: string) => void>();
        (fs.watch as jasmine.Spy).andCallFake((dir, listener) => {
          watchers.set(dir, listener);
          return { on: () => {} };
        });
        // Route simulated events through the watcher for the changed file's directory.
        notifyFileChanged = (filePath, eventType) => {
          const dir = fs.realpathSync(path.dirname(filePath));
          watchers.get(dir)?.(eventType, path.basename(filePath));
        };
      });

      it('keeps reloading it after an editor saves by replacing it', function () {
        const user = loadWithUserKeymap(keymapWith('a'));
        let previousKey = 'a';
        for (const key of ['b', 'c']) {
          const tempPath = `${keymapPath}.tmp`;
          fs.writeFileSync(tempPath, JSON.stringify(keymapWith(key)));
          fs.renameSync(tempPath, keymapPath);
          notifyFileChanged(tempPath, 'rename');
          expect(user.getBindingsForCommand(archiveCommand)).toEqual([previousKey]);
          notifyFileChanged(keymapPath, 'rename');
          expect(user.getBindingsForCommand(archiveCommand)).toEqual([key]);
          previousKey = key;
        }
      });

      it('reloads it when it is a link and the file it points to changes', function () {
        const realDir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-linked-'));
        try {
          const realPath = path.join(realDir, 'my-keys.json');
          fs.writeFileSync(realPath, '{}');
          fs.symlinkSync(realPath, keymapPath);
          const user = loadWithUserKeymap(keymapWith('a'));
          fs.writeFileSync(realPath, JSON.stringify(keymapWith('b')));
          notifyFileChanged(realPath, 'change');
          expect(user.getBindingsForCommand(archiveCommand)).toEqual(['b']);
        } finally {
          fs.rmSync(realDir, { recursive: true, force: true });
        }
      });
    });

    if (process.platform === 'darwin') {
      for (const linked of [false, true]) {
        it(`reloads consecutive replacements without directory events (${linked ? 'symlink' : 'file'})`, function () {
          waitsForPromise(async () => {
            const keymapPath = path.join(configDirPath, 'keymap.json');
            const targetDir = linked
              ? fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-linked-'))
              : configDirPath;
            const targetPath = linked ? path.join(targetDir, 'my-keys.json') : keymapPath;
            if (linked) {
              fs.writeFileSync(targetPath, '{}');
              fs.symlinkSync(targetPath, keymapPath);
            }
            (fs.watchFile as jasmine.Spy).andCallThrough();
            const command = 'core:archive-item';

            try {
              const user = loadWithUserKeymap({ [command]: ['a'] });
              await delay(250);
              for (const key of ['b', 'c']) {
                const tempPath = `${targetPath}.tmp`;
                fs.writeFileSync(tempPath, JSON.stringify({ [command]: [key] }));
                fs.renameSync(tempPath, targetPath);
                const deadline = Date.now() + 1500;
                while (user.getBindingsForCommand(command)[0] !== key && Date.now() < deadline) {
                  await delay(25);
                }
                expect(user.getBindingsForCommand(command)).toEqual([key]);
              }
            } finally {
              fs.unwatchFile(keymapPath);
              if (linked) fs.rmSync(targetDir, { recursive: true, force: true });
            }
          });
        });
      }
    }

    it("still knows a command's keys from before the user keymap", function () {
      const user = loadWithUserKeymap({ 'core:archive-item': ['y'] });
      expect(user.getDefaultBindingsForCommand('core:archive-item')).toEqual(['e']);
    });
  });

  describe('isCharacterKeyShortcut', function () {
    it('is a key typed without Ctrl, Alt or Cmd, alone or in a sequence', function () {
      for (const keys of ['e', 'shift+3', '#', 'g i', 'space', '+']) {
        expect(isCharacterKeyShortcut(keys)).toBe(true);
      }
    });

    it('is not a key with Ctrl, Alt or Cmd, nor a non-character key', function () {
      for (const keys of [
        'mod+e',
        'ctrl+e',
        'alt+e',
        'command+e',
        'mod++',
        'g mod+i',
        'enter',
        'escape',
        'f5',
        'shift+up',
      ]) {
        expect(isCharacterKeyShortcut(keys)).toBe(false);
      }
    });
  });

  describe('MenuManager', function () {
    it('shows only the keys that run commands now', function () {
      const active = { 'core:archive-item': [] as string[] };
      spyOn(AppEnv.keymaps, 'getActiveBindingsForAllCommands').andReturn(active);
      // The spec runner already spies on sendToBrowserProcess for every spec.
      spyOn(window, 'requestAnimationFrame').andCallFake((callback) => callback(0));
      (AppEnv.menu as any).pendingUpdateOperation = false;
      AppEnv.menu.update();
      expect((AppEnv.menu.sendToBrowserProcess as jasmine.Spy).mostRecentCall.args[1]).toBe(active);
    });
  });
});
