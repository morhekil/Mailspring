import { ElectronApplication, expect, Page, test } from '@playwright/test';
import { closeApp, closeComposerWindows, findComposer, launchApp, openThread } from '../helpers';

async function waitForPopout(app: ElectronApplication, mainWindow: Page) {
  let composer: Page;
  await expect
    .poll(async () => {
      for (const page of app.windows()) {
        if (page !== mainWindow && (await page.locator('.composer-inner-wrap').count())) {
          composer = page;
          return true;
        }
      }
      return false;
    })
    .toBe(true);
  return composer!;
}

test('a fresh composer switches format and keeps exact source through keyboard preview', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.locator('.item-compose').click();
    const composer = (await findComposer(electronApp))!;
    await expect(composer.getByRole('button', { name: 'Use Markdown' })).toBeVisible();
    await composer.getByRole('button', { name: 'Use Markdown' }).press('Enter');

    const source = composer.getByRole('textbox', { name: 'Markdown source' });
    await expect(source).toBeFocused();
    await composer.getByRole('button', { name: 'Use Rich Text' }).press('Enter');
    await expect(source).toBeHidden();
    await composer.getByRole('button', { name: 'Use Markdown' }).press('Enter');

    const text = 'first **line**  \nsecond café\n\n    code\n';
    await source.fill(text);
    await expect(composer.getByRole('button', { name: 'Use Rich Text' })).toBeHidden();

    const toggle = composer.getByRole('button', { name: 'Preview' });
    await source.press('Shift+Tab');
    await expect(toggle).toBeFocused();
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(source).toBeHidden();
    const preview = composer.frameLocator('iframe[title="Markdown preview"]');
    await expect(preview.locator('strong')).toHaveText('line');
    await expect(preview.locator('pre code')).toHaveText('code\n');

    await toggle.press('Space');
    await expect(source).toBeFocused();
    await expect(source).toHaveValue(text);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('the Markdown default applies to new mail and replies, with Option for plain text', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.keyboard.press('Meta+,');
    await mainWindow
      .locator('.preferences-sidebar .item')
      .getByText('Mail', { exact: true })
      .click();
    const setting = mainWindow.getByRole('switch', { name: 'Use Markdown for new drafts' });
    await expect(setting).toHaveAttribute('aria-checked', 'false');
    await setting.press('Space');
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    await mainWindow.getByRole('button', { name: 'Mail', exact: true }).click();
    await expect(mainWindow.locator('.preferences-wrap')).toBeHidden();

    await mainWindow.locator('.item-compose').click();
    const newMail = (await findComposer(electronApp))!;
    await expect(newMail.getByRole('textbox', { name: 'Markdown source' })).toHaveValue('');
    await closeComposerWindows(electronApp);

    await mainWindow.locator('.item-compose').click({ modifiers: ['Alt'] });
    const plain = (await findComposer(electronApp))!;
    await expect(plain.locator('.composer-editor-plaintext textarea')).toHaveValue('');
    await closeComposerWindows(electronApp);

    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const source = mainWindow.getByRole('textbox', { name: 'Markdown source' });
    await expect(source).toHaveValue('');
    const text = 'The **reply**.  \n\n';
    await source.fill(text);
    await mainWindow.getByRole('button', { name: 'Preview' }).press('Enter');
    const preview = mainWindow.frameLocator('iframe[title="Markdown preview"]');
    await expect(preview.locator('strong')).toHaveText('reply');
    await expect(preview.locator('blockquote.gmail_quote')).toHaveCount(1);
    await expect(preview.locator('blockquote.gmail_quote')).toContainText('synthetic message');

    await mainWindow.locator('.show-popout').click();
    const popped = await waitForPopout(electronApp, mainWindow);
    await expect(popped.getByRole('textbox', { name: 'Markdown source' })).toHaveValue(text);
    await popped.getByRole('button', { name: 'Preview' }).press('Enter');
    await expect(
      popped.frameLocator('iframe[title="Markdown preview"]').locator('.gmail_quote')
    ).toHaveCount(1);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
