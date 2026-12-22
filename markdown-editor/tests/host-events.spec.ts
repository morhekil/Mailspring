import { expect, test, type Page } from '@playwright/test';

const body = (page: Page) => page.getByRole('textbox', { name: 'Message body' });
const source = (page: Page) => page.evaluate(() => window.playground.editor.getDocument().source);
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function openBlank(page: Page) {
  await page.goto('/#blank');
  await expect(body(page)).toBeFocused();
}

test('the host can resend the same text or replace it', async ({ page }) => {
  await openBlank(page);
  await page.keyboard.type('draft');
  await page.getByRole('tab', { name: 'Host' }).click();
  await page.getByRole('button', { name: 'Send the same text again' }).click();
  await body(page).focus();
  await page.keyboard.press(`${mod}+z`);
  expect(await source(page), 'an identical update keeps undo').not.toBe('draft');
  await page.keyboard.press(`${mod}+Shift+z`);
  expect(await source(page)).toBe('draft');

  await page.getByRole('button', { name: 'Replace with a newer copy' }).click();
  const replaced = await source(page);
  expect(replaced).toMatch(/^draft\n\n/);
  await body(page).focus();
  await page.keyboard.press(`${mod}+z`);
  expect(await source(page)).toBe(replaced);
});

test('shows received files on the page and inserts nothing', async ({ page }) => {
  await openBlank(page);
  await body(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File(['12345'], 'notes.txt', { type: 'text/plain' }));
    clipboardData.setData('text/plain', 'notes.txt');
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    );
  });
  const files = page.getByRole('list', { name: 'Files received' });
  await expect(files.getByRole('listitem')).toHaveCount(1);
  await expect(files).toContainText('notes.txt');
  await expect(files).toContainText('5 bytes');
  expect(await source(page)).toBe('');
  await page.getByRole('button', { name: 'Clear files' }).click();
  await expect(files).toBeHidden();
});

test('the send shortcut reaches the host with the last character, except while composing', async ({
  page,
}) => {
  await openBlank(page);
  await page.keyboard.type('Done.');
  await body(page).evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        metaKey: true,
        ctrlKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      })
    );
  });
  const status = page.getByRole('status');
  await expect(status).not.toContainText('Send');
  await page.keyboard.press(`${mod}+Enter`);
  await expect(status).toContainText('Send requested with 5 characters');
  expect(await source(page)).toBe('Done.');
});
