import { expect, test, type Page } from '@playwright/test';

const body = (page: Page) => page.getByRole('textbox', { name: 'Message body' });
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

test('T11.1 typing or pasting HTML tags creates no matching elements in the editor DOM', async ({
  page,
}) => {
  await page.goto('/#blank');
  await page.waitForFunction(() => !!(window as any).playground?.editor);

  // Type raw HTML — each character enters the editor as literal text via beforeinput.
  await body(page).focus();
  await page.keyboard.type('<img src=x onerror=alert(1)>');
  await expect(body(page).locator('img')).toHaveCount(0);

  const sourceAfterTyping = await page.evaluate<string>(
    () => (window as any).playground.editor.getDocument().source
  );
  expect(sourceAfterTyping).toContain('<img src=x');

  // Paste plain text with HTML content. The editor does not yet handle insertFromPaste,
  // so the browser's native paste runs; check DOM safety only.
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
});

test('T11.2 javascript: link destinations are literal text in the editor and in email HTML', async ({
  page,
}) => {
  // The 'literal' sample contains [Script](javascript:alert(1)) and other blocked schemes.
  await page.goto('/#literal');
  await page.waitForFunction(() => !!(window as any).playground?.editor);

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
  // The 'elements' sample has links rendered as .md-link spans.
  await page.goto('/#elements');
  await page.waitForFunction(() => !!(window as any).playground?.editor);

  // Links are currently rendered as <span class="md-link">, not <a> elements.
  // Verify clicking them causes no navigation regardless of button or modifier.
  const before = page.url();
  const link = body(page).locator('.md-link').first();
  await link.click();
  await link.click({ modifiers: [mod] });
  await link.click({ button: 'middle' });

  expect(context.pages()).toHaveLength(1);
  // Compare against the pre-click URL — passes on any port and catches same-origin nav.
  await expect(page).toHaveURL(before);
});

test('T11.4 table cells with XSS content draw as literal text', async ({ page }) => {
  // The 'literal' sample ends with:
  //   | <img src=x onerror=alert(1)> | [x](javascript:alert(1)) |
  await page.goto('/#literal');
  await page.waitForFunction(() => !!(window as any).playground?.editor);

  await expect(body(page).locator('table img[onerror]')).toHaveCount(0);
  await expect(body(page).locator('table a[href^="javascript:"]')).toHaveCount(0);

  // The raw text must appear in the rendered table cells.
  const tableText = await body(page).locator('table').last().textContent();
  expect(tableText).toMatch(/onerror/);
  expect(tableText).toMatch(/javascript:/);
});
