import { expect, test } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { closeApp, launchApp, prepareTestConfigDir } from '../helpers';

test('Playwright keeps crash reports inside its test profile', async () => {
  const configDir = prepareTestConfigDir();
  let electronApp: Awaited<ReturnType<typeof launchApp>>['electronApp'] | undefined;
  try {
    ({ electronApp } = await launchApp(configDir));
    const crashReporterSettings = await electronApp.evaluate(({ app, crashReporter }) => ({
      directory: app.getPath('crashDumps'),
      uploadsEnabled: crashReporter.getUploadToServer(),
    }));

    const crashDumpsPath = path.join(configDir, 'Crashpad');
    expect.soft(crashReporterSettings).toEqual({
      directory: crashDumpsPath,
      uploadsEnabled: false,
    });
    expect(fs.existsSync(path.join(crashDumpsPath, 'settings.dat'))).toBe(true);
  } finally {
    if (electronApp) await closeApp(electronApp, configDir);
    else fs.rmSync(configDir, { recursive: true, force: true });
  }
});
