import { expect, test } from '@playwright/test';
import { closeApp, closeComposerWindows, launchApp, openThread } from '../helpers';
import { markdownEditor, quoteFrame, sessionSource } from '../markdown-helpers';

test('a fresh rich reply can switch to Markdown after focusing the editor', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.waitForFunction(() => {
      const { SignatureStore, ComponentRegistry } = (window as any).$m;
      return (
        SignatureStore.signatureForEmail('account1@example.test')?.id === 'initial' &&
        ComponentRegistry.findComponentsMatching({ role: 'Composer:FromFieldComponents' }).length >
          0
      );
    });
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const richEditor = mainWindow.locator('.RichEditor-root [contenteditable="true"]');
    await richEditor.focus();
    await richEditor.press('ArrowRight');
    const changeFormat = mainWindow.getByRole('button', { name: 'Use Markdown' });
    await expect(changeFormat).toBeVisible();
    await changeFormat.press('Enter');

    await expect(markdownEditor(mainWindow)).toBeFocused();
    expect(await sessionSource(mainWindow)).toBe('');
    await mainWindow.keyboard.type('**Reply**');
    await expect(markdownEditor(mainWindow).locator('strong')).toContainText('Reply');
    const frame = quoteFrame(mainWindow);
    await expect(frame.locator('signature a')).toHaveText('Mailspring');
    await expect(frame.locator('.gmail_quote_attribution')).toHaveCount(1);
    await expect(frame.locator('blockquote.gmail_quote p').first()).toContainText(
      'synthetic message'
    );
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
