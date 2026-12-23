import { app, require as remoteRequire } from '@electron/remote';
import fs from 'fs';
import path from 'path';

describe('Crash reporting in Jasmine', () => {
  it('stores reports in the spec launch profile and keeps them local', () => {
    const { crashReporter } = remoteRequire('electron') as typeof import('electron');
    const crashDumpsPath = path.join(app.getPath('userData'), 'Crashpad');

    expect(app.getPath('crashDumps')).toBe(crashDumpsPath);
    expect(fs.existsSync(path.join(crashDumpsPath, 'settings.dat'))).toBe(true);
    expect(crashReporter.getUploadToServer()).toBe(false);
  });
});
