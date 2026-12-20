import { test, expect, Page } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'path';
import { closeApp, launchApp, openThread, prepareTestConfigDir } from '../helpers';

// Typing in the Markdown source must stay cheap when the draft carries a long quoted
// message: this reply quotes ~200 KB of HTML and already holds a few KB of Markdown.
const quotedParagraph =
  '<p>Lorem ipsum <b>dolor</b> sit amet, <a href="https://example.com/a">consectetur</a> ' +
  'adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.</p>' +
  '<table><tr><td>Quarter</td><td>Revenue</td></tr><tr><td>Q1</td><td>12,400</td></tr></table>';
const quotedBody = quotedParagraph.repeat(800);
const existingSource =
  '## Notes\n\n- one **bold** item with `code`\n- [a link](https://example.com)\n\n'.repeat(50);

async function measureTyping(page: Page, text: string) {
  await page.evaluate(() => {
    const w = window as any;
    w.__typing = { frame: [], sync: [], preview: [], longTasks: [] };
    let inputStart = 0;
    let keyStart = 0;
    window.addEventListener('keydown', () => (keyStart = performance.now()), true);
    // Fires once the update that patched the authored HTML, layout read included, returns.
    const frame = document.querySelector('iframe[title="Markdown preview"]') as HTMLIFrameElement;
    new MutationObserver(() => w.__typing.preview.push(performance.now() - keyStart)).observe(
      frame.contentDocument.querySelector('#authored'),
      { childList: true }
    );
    window.addEventListener('input', () => (inputStart = performance.now()), true);
    // React's delegated handler and its synchronous re-render run between the two phases.
    window.addEventListener('input', () => w.__typing.sync.push(performance.now() - inputStart));
    window.addEventListener(
      'keydown',
      () => {
        const start = performance.now();
        requestAnimationFrame(() => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => w.__typing.frame.push(performance.now() - start);
          channel.port2.postMessage(0);
        });
      },
      true
    );
    new PerformanceObserver((list) =>
      w.__typing.longTasks.push(...list.getEntries().map((entry) => entry.duration))
    ).observe({ type: 'longtask' });
  });
  await page.keyboard.type(text, { delay: 40 });
  await page.waitForTimeout(500);
  const result = await page.evaluate(() => (window as any).__typing);
  const summary = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) =>
      +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(1);
    return { n: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
  };
  return {
    sync: summary(result.sync),
    frame: summary(result.frame),
    preview: summary(result.preview),
    longTasks: result.longTasks.length,
  };
}

test('typing Markdown in a reply with a long quote stays responsive', async () => {
  const dir = prepareTestConfigDir();
  const db = new Database(path.join(dir, 'edgehill.db'));
  const bodyColumn = (db.pragma('table_info(MessageBody)') as any[])[1].name;
  db.prepare(`UPDATE MessageBody SET ${bodyColumn} = ?`).run(quotedBody);
  db.close();

  const { electronApp, mainWindow, configDir } = await launchApp(dir);
  try {
    await mainWindow.evaluate(() => AppEnv.config.set('core.composing.markdown', true));
    // Rendering the 200 KB message can outlast openThread's own wait on a cold start.
    await expect(() => openThread(mainWindow, 0)).toPass({ timeout: 30_000 });
    await mainWindow.keyboard.press('r');
    const source = mainWindow.getByRole('textbox', { name: 'Markdown source' });
    await source.fill(existingSource);
    await source.press('Meta+ArrowDown');
    const preview = mainWindow.frameLocator('iframe[title="Markdown preview"]');
    await expect(preview.locator('#generated table')).toHaveCount(800);
    await preview
      .locator('#generated table')
      .first()
      .evaluate((table) => {
        (table as any).keptAcrossTyping = true;
      });

    const stats = await measureTyping(
      mainWindow,
      'Thanks for the **update**, see `notes` below. '.repeat(3)
    );
    console.log('markdown typing', JSON.stringify(stats));

    await expect(source).toHaveValue(/see `notes` below\. $/);
    // The preview shows what was typed, scrolled to it, without re-creating the quote.
    await expect(preview.locator('#authored p').last()).toHaveText(/see notes below\.$/);
    await expect(preview.locator('#authored p').last()).toBeInViewport();
    expect(
      await preview
        .locator('#generated table')
        .first()
        .evaluate((table: any) => table.keptAcrossTyping)
    ).toBe(true);
    // Measured p95: ~3 ms sync, ~10 ms to the next frame, ~13 ms until the preview is patched.
    // Work that scales with the quote costs tens of ms per key; the ceilings leave room for a
    // slower or loaded machine.
    expect(stats.sync.p95).toBeLessThan(16);
    expect(stats.frame.p95).toBeLessThan(50);
    expect(stats.preview.p95).toBeLessThan(50);
  } finally {
    await closeApp(electronApp, configDir);
  }
});
