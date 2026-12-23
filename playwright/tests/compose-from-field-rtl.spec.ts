import fs from 'fs';
import path from 'path';
import { expect, Locator, Page, test } from '@playwright/test';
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

async function expectBrackets(sender: Locator, email: string) {
  await expect(sender).toContainText(`<${email}>`);
  const edges = await sender.evaluate((element, address) => {
    const start = element.textContent!.indexOf(`<${address}>`);
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const character = (index: number) => {
      walker.currentNode = element;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const length = node.textContent!.length;
        if (index < length) {
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          return range.getBoundingClientRect();
        }
        index -= length;
      }
      throw new Error('Sender character is missing');
    };
    const opening = character(start);
    const first = character(start + 1);
    const last = character(start + address.length);
    const closing = character(start + address.length + 1);
    return { opening: opening.right, first: first.left, last: last.right, closing: closing.left };
  }, email);
  console.log(`${email} bracket edges: ${JSON.stringify(edges)}`);
  expect.soft(edges.first).toBeLessThan(edges.last);
  expect
    .soft(Math.abs(edges.opening - edges.first), 'opening bracket meets address')
    .toBeLessThan(1);
  expect
    .soft(Math.abs(edges.closing - edges.last), 'closing bracket meets address')
    .toBeLessThan(1);
}

/** An account with an alias gets the From dropdown; one without shows a plain name. */
function fromProfile(language: string, sender: string) {
  const dir = profile((core) => (core.intl = { language }));
  if (sender === 'dropdown') {
    const file = path.join(dir, 'config.json');
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    config['*'].accounts[0].aliases = ['اسم مستعار <alias@example.test>'];
    fs.writeFileSync(file, JSON.stringify(config, null, 2));
  }
  return dir;
}

for (const language of ['en', 'ar']) {
  for (const sender of ['name', 'dropdown']) {
    test(`From label and bracketed address stay in order (${language}, ${sender})`, async ({}, info) => {
      const profileDir = fromProfile(language, sender);
      const { electronApp, mainWindow, configDir } = await launchApp(profileDir);
      try {
        await openThread(mainWindow, 0);
        await mainWindow.keyboard.press('r');
        const field = mainWindow.locator('.from-field');
        const dropdown = field.locator(':scope > .button-dropdown');
        const visibleSender =
          sender === 'dropdown'
            ? dropdown.locator('.only-item')
            : field.locator('.from-single-name');
        await visibleSender.waitFor();
        await field.screenshot({ path: info.outputPath('from.png') });

        const { rtl, gap } = await fromGap(mainWindow);
        console.log(`${language} ${sender}: rtl=${rtl} gap=${gap}`);
        expect(rtl).toBe(language === 'ar');
        expect(gap).toBeGreaterThan(0);
        await expectBrackets(visibleSender, 'account1@example.test');

        if (sender === 'dropdown') {
          await visibleSender.click();
          const alias = dropdown.locator('.contact.is-alias');
          await expect(alias).toBeVisible();
          await dropdown
            .locator('.secondary-items')
            .screenshot({ path: info.outputPath('aliases.png') });
          await expectBrackets(alias, 'alias@example.test');
          await alias.click();
          await expectBrackets(visibleSender, 'alias@example.test');
          const aliasGap = (await fromGap(mainWindow)).gap;
          console.log(`${language} selected alias: gap=${aliasGap}`);
          expect(aliasGap).toBeGreaterThan(0);
          await field.screenshot({ path: info.outputPath('from-alias.png') });
        }
      } finally {
        await closeComposerWindows(electronApp);
        await closeApp(electronApp, configDir);
      }
    });
  }
}
