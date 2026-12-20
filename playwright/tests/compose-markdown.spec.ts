import { expect, test } from '@playwright/test';
import { closeApp, closeComposerWindows, findComposer, launchApp } from '../helpers';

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
