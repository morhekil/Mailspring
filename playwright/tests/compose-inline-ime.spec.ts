import { expect, test } from '@playwright/test';
import { closeApp, launchApp, openThread } from '../helpers';

test('an inline reply keeps the caret after an IME commit', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');

    const body = mainWindow.locator('.composer-inner-wrap [data-slate-editor]');
    await body.click();
    await mainWindow.keyboard.type('ok ');
    const cdp = await mainWindow.context().newCDPSession(mainWindow);
    const textBeforeCaret = () =>
      body.evaluate((element) => {
        const selection = window.getSelection();
        if (!selection?.isCollapsed || !selection.anchorNode) return '';
        if (!element.contains(selection.anchorNode)) return '';
        const range = document.createRange();
        range.selectNodeContents(element);
        range.setEnd(selection.anchorNode, selection.anchorOffset);
        return range.toString();
      });

    await cdp.send('Input.imeSetComposition', {
      text: 'nihao',
      selectionStart: 5,
      selectionEnd: 5,
    });
    await cdp.send('Input.insertText', { text: '你好' });

    await expect(body).toContainText('ok 你好');
    await expect.poll(textBeforeCaret).toMatch(/ok 你好$/);
    await mainWindow.keyboard.type('x');
    await expect(body).toContainText('ok 你好x');

    // Slate must use the legacy input path after the Chrome workaround.
    const usesNativeBeforeInput = await body.evaluate(
      () => require('slate-dev-environment').HAS_INPUT_EVENTS_LEVEL_2
    );
    expect(usesNativeBeforeInput).toBe(false);
    await cdp.detach();
  } finally {
    await closeApp(electronApp, configDir);
  }
});
