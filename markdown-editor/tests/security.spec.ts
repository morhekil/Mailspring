import { expect, test, type Page } from '@playwright/test';

const body = (page: Page) => page.getByRole('textbox', { name: 'Message body' });
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function editorReady(page: Page): Promise<boolean> {
  return page.evaluate(() => typeof (window as any).playground?.editor?.getDocument === 'function');
}

test('T11.1 typing or pasting HTML tags creates no matching elements in the editor DOM', async ({
  page,
}) => {
  await page.goto('/#blank');
  test.skip(!(await editorReady(page)), 'editor.ts not yet built');

  // Type raw HTML — each character enters the editor as literal text.
  await body(page).focus();
  await page.keyboard.type('<img src=x onerror=alert(1)>');
  await expect(body(page).locator('img')).toHaveCount(0);

  // Paste plain text with HTML content.
  await page.evaluate(() => {
    const el = document.querySelector('[role=textbox]')!;
    const dt = new DataTransfer();
    dt.setData('text/plain', '<script>alert(1)</script><iframe src=x>');
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
    );
  });
  await expect(body(page).locator('script')).toHaveCount(0);
  await expect(body(page).locator('iframe')).toHaveCount(0);

  // Source must contain the raw characters.
  const source = await page.evaluate<string>(
    () => (window as any).playground.editor.getDocument().source
  );
  expect(source).toContain('<img');
  expect(source).toContain('<script>');
});

test('T11.2 javascript: link destinations are literal text in the editor and in email HTML', async ({
  page,
}) => {
  // The 'literal' sample contains [Script](javascript:alert(1)) and other blocked schemes.
  await page.goto('/#literal');
  test.skip(!(await editorReady(page)), 'editor.ts not yet built');

  // No clickable anchor with a javascript: href exists in the editor DOM.
  await expect(body(page).locator('a[href^="javascript:"]')).toHaveCount(0);

  // The email renderer must also suppress these destinations.
  const html = await page.evaluate(async () => {
    const { renderEmail } = await import('/email.ts' as string);
    return renderEmail((window as any).playground.editor.getDocument()) as string;
  });
  expect(html).not.toMatch(/href=["']javascript:/i);
});

test('T11.3 clicking a styled link in the editor opens no window and navigates nowhere', async ({
  page,
  context,
}) => {
  // The 'elements' sample has several HTTP links rendered as styled anchors.
  await page.goto('/#elements');
  test.skip(!(await editorReady(page)), 'editor.ts not yet built');

  const link = body(page).locator('a').first();

  // Plain click, modifier click and middle click must all stay on the same page.
  await link.click();
  await link.click({ modifiers: [mod] });
  await link.click({ button: 'middle' });

  expect(context.pages()).toHaveLength(1);
  await expect(page).toHaveURL(/4173/);
});

test('T11.4 table cells with XSS content draw as literal text', async ({ page }) => {
  // The 'literal' sample ends with:
  //   | <img src=x onerror=alert(1)> | [x](javascript:alert(1)) |
  await page.goto('/#literal');
  test.skip(!(await editorReady(page)), 'editor.ts not yet built');

  await expect(body(page).locator('table img[onerror]')).toHaveCount(0);
  await expect(body(page).locator('table a[href^="javascript:"]')).toHaveCount(0);

  // The raw text must appear in the rendered table cells.
  const tableText = await body(page).locator('table').last().textContent();
  expect(tableText).toMatch(/onerror/);
  expect(tableText).toMatch(/javascript:/);
});
