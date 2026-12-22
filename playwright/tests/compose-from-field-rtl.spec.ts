import fs from 'fs';
import path from 'path';
import { expect, Page, test } from '@playwright/test';
import { closeApp, closeComposerWindows, launchApp, openThread } from '../helpers';
import { profile } from '../markdown-helpers';

/** Space between the From label and the sender, measured in the reading direction. */
const fromGap = (page: Page) =>
  page.locator('.from-field').evaluate((field) => {
    const label = field.querySelector('.composer-field-label')!.getBoundingClientRect();
    const sender = field
      .querySelector('.from-single-name, .button-dropdown')!
      .getBoundingClientRect();
    const rtl = getComputedStyle(field).direction === 'rtl';
    return { rtl, gap: rtl ? label.left - sender.right : sender.left - label.right };
  });

/** An account with an alias gets the From dropdown; one without shows a plain name. */
function fromProfile(language: string, sender: string) {
  const dir = profile((core) => (core.intl = { language }));
  if (sender === 'dropdown') {
    const file = path.join(dir, 'config.json');
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    config['*'].accounts[0].aliases = ['Alias <alias@example.test>'];
    fs.writeFileSync(file, JSON.stringify(config, null, 2));
  }
  return dir;
}

for (const language of ['en', 'ar']) {
  for (const sender of ['name', 'dropdown']) {
    test(`From label clears the sender (${language}, ${sender})`, async ({}, info) => {
      const profileDir = fromProfile(language, sender);
      const { electronApp, mainWindow, configDir } = await launchApp(profileDir);
      try {
        await openThread(mainWindow, 0);
        await mainWindow.keyboard.press('r');
        await mainWindow
          .locator(
            `.from-field ${sender === 'dropdown' ? '.button-dropdown' : '.from-single-name'}`
          )
          .waitFor();
        await mainWindow.locator('.from-field').screenshot({ path: info.outputPath('from.png') });

        const { rtl, gap } = await fromGap(mainWindow);
        console.log(`${language} ${sender}: rtl=${rtl} gap=${gap}`);
        expect(rtl).toBe(language === 'ar');
        expect(gap).toBeGreaterThanOrEqual(0);
      } finally {
        await closeComposerWindows(electronApp);
        await closeApp(electronApp, configDir);
      }
    });
  }
}
