import { expect, Page, test } from '@playwright/test';
import { closeApp, launchApp, openThread } from '../helpers';
import {
  markdownEditor,
  profile,
  QUOTE_FRAME,
  quoteFrame,
  seedMessageBodies,
  sessionSource,
  setSource,
} from '../markdown-helpers';

// Typing Markdown must stay cheap when the draft carries a long quoted message: this reply
// quotes ~200 KB of HTML and already holds a few KB of Markdown.
const quotedParagraph =
  '<p>Lorem ipsum <b>dolor</b> sit amet, <a href="https://example.com/a">consectetur</a> ' +
  'adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.</p>' +
  '<table><tr><td>Quarter</td><td>Revenue</td></tr><tr><td>Q1</td><td>12,400</td></tr></table>';
const quotedBody = quotedParagraph.repeat(800);
const existingSource =
  '## Notes\n\n- one **bold** item with `code`\n- [a link](https://example.com)\n\n'.repeat(50);
// 60 characters, the same as the recorded packaged baseline.
const typed = 'Thanks for sending an **update**. Please see `notes` below. ';

async function replyWithLongQuote() {
  const dir = profile(() => {});
  seedMessageBodies(dir, quotedBody);
  const app = await launchApp(dir);
  // Rendering the 200 KB message can outlast openThread's own wait on a cold start.
  await expect(() => openThread(app.mainWindow, 0)).toPass({ timeout: 30_000 });
  await app.mainWindow.keyboard.press('r');
  await expect(markdownEditor(app.mainWindow)).toBeVisible();
  await setSource(app.mainWindow, existingSource);
  await markdownEditor(app.mainWindow).press('Meta+ArrowDown');
  await expect(quoteFrame(app.mainWindow).locator('table')).toHaveCount(800);
  return app;
}

/** Records the cost of each keystroke, and whether every quoted node survived it. */
async function startMeasuring(page: Page) {
  await page.evaluate((selector) => {
    const w = window as any;
    w.__typing = { sync: [], frame: [], longTasks: [], quoteChanges: [], checked: 0 };
    const frame = () => document.querySelector(selector) as HTMLIFrameElement;
    const quoted = () => {
      const doc = frame().contentDocument;
      if (!doc) throw new Error('The quote frame has no document');
      return Array.from(doc.body.querySelectorAll('*'));
    };
    const nodes = quoted();
    w.__typing.nodes = nodes.length;
    let inputStart = 0;
    // The editor applies each keystroke in its `beforeinput` listener, between these two.
    window.addEventListener('beforeinput', () => (inputStart = performance.now()), true);
    window.addEventListener('beforeinput', () =>
      w.__typing.sync.push(performance.now() - inputStart)
    );
    window.addEventListener(
      'keydown',
      () => {
        const start = performance.now();
        requestAnimationFrame(() => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            w.__typing.frame.push(performance.now() - start);
            const now = quoted();
            w.__typing.checked++;
            if (now.length !== nodes.length || now.some((node, i) => node !== nodes[i])) {
              w.__typing.quoteChanges.push(w.__typing.checked);
            }
          };
          channel.port2.postMessage(0);
        });
      },
      true
    );
    new PerformanceObserver((list) =>
      w.__typing.longTasks.push(...list.getEntries().map((entry) => entry.duration))
    ).observe({ type: 'longtask' });
  }, QUOTE_FRAME);
}

function summary(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) =>
    +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(1);
  return { n: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}

test('typing Markdown in a reply with a long quote stays responsive', async () => {
  const { electronApp, mainWindow, configDir } = await replyWithLongQuote();
  try {
    await startMeasuring(mainWindow);
    await mainWindow.keyboard.type(typed, { delay: 40 });
    await mainWindow.waitForTimeout(500);
    const { sync, frame, longTasks, quoteChanges, checked, nodes } = await mainWindow.evaluate(
      () => (window as any).__typing
    );
    const stats = { sync: summary(sync), frame: summary(frame), longTasks };
    console.log('markdown typing', JSON.stringify(stats));

    expect(await sessionSource(mainWindow)).toBe(existingSource + typed);
    expect(nodes).toBeGreaterThan(5_000);
    expect(checked).toBeGreaterThanOrEqual(typed.length);
    expect(quoteChanges).toEqual([]);
    expect(stats.sync.n).toBe(typed.length);
    expect(stats.sync.p95).toBeLessThan(16);
    expect(stats.frame.p95).toBeLessThan(50);
    expect(Math.max(0, ...longTasks)).toBeLessThanOrEqual(100);
  } finally {
    await closeApp(electronApp, configDir);
  }
});

test('the text being typed stays in view above a long quote', async () => {
  const { electronApp, mainWindow, configDir } = await replyWithLongQuote();
  try {
    await mainWindow.keyboard.press('Enter');
    await mainWindow.keyboard.press('Enter');
    await mainWindow.keyboard.type('Last words.');
    const lastLine = markdownEditor(mainWindow).getByText('Last words.');
    await expect(lastLine).toBeInViewport({ ratio: 1 });
  } finally {
    await closeApp(electronApp, configDir);
  }
});
