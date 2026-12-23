import { expect, Page, test } from '@playwright/test';
import { closeApp, launchApp, openThread } from '../helpers';
import {
  markdownEditor,
  profile,
  sessionBody,
  sessionSource,
  setSource,
} from '../markdown-helpers';

// Timings are only comparable when nothing else is building or testing on the machine. Run alone:
//   MAILSPRING_E2E_BACKGROUND=1 npm run test:e2e -- compose-markdown-perf compose-markdown-typing

const percentile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(1);
};

/**
 * T1.3: from the click on Compose to the first frame after the body field appears, in the pop-out
 * composer. The selector also matches a textarea composer, so that this measures a build without
 * the inline editor. Set MAILSPRING_E2E_OPEN_BASELINE_MS to such a build's median, taken on the
 * same machine with the same kind of build (dev or packaged).
 */
test('a new message opens its body field quickly', async () => {
  test.setTimeout(120_000);
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    const samples: number[] = [];
    for (let index = 0; index < 10; index++) {
      const compose = mainWindow.locator('.item-compose');
      await compose.hover();
      await compose.evaluate((button) => {
        button.addEventListener(
          'click',
          () => ((window as any).composeClick = performance.timeOrigin + performance.now()),
          { capture: true, once: true }
        );
      });

      let resolveReady: (result: { page: Page; ready: number }) => void;
      const ready = new Promise<{ page: Page; ready: number }>((r) => (resolveReady = r));
      const watch = async (page: Page) => {
        if (page === mainWindow) return;
        try {
          const field = page.locator(
            'textarea[aria-label="Markdown source"], [role="textbox"][aria-label="Message body"]'
          );
          const timestamp = await field.evaluate(
            async () => {
              await new Promise<void>((r) => requestAnimationFrame(() => r()));
              return performance.timeOrigin + performance.now();
            },
            undefined,
            { timeout: 10_000 }
          );
          resolveReady({ page, ready: timestamp });
        } catch {
          // Other renderer windows can close while this waits for the field.
        }
      };
      electronApp.on('window', watch);
      electronApp.windows().forEach(watch);
      try {
        await compose.click();
        const result = await Promise.race([
          ready,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Composer timeout')), 11_000).unref()
          ),
        ]);
        const clicked = await mainWindow.evaluate(() => (window as any).composeClick);
        samples.push(result.ready - clicked);
        await result.page.close();
      } finally {
        electronApp.off('window', watch);
      }
    }
    const median = (percentile(samples, 0.4) + percentile(samples, 0.5)) / 2;
    console.log('composer open', JSON.stringify({ median, samples }));
    const baseline = Number(process.env.MAILSPRING_E2E_OPEN_BASELINE_MS);
    if (baseline) expect(median).toBeLessThanOrEqual(baseline + 50);
  } finally {
    await closeApp(electronApp, configDir);
  }
});

/**
 * T10.4 in the composer, where each keystroke also runs the host's `onChange`: it renders the
 * email body and updates the draft session before the keystroke's handler returns.
 */
test('typing in a 150 KB draft stays responsive at its start, middle and end', async () => {
  test.setTimeout(180_000);
  // The 150 KB draft that the standalone editor's own benchmarks use. Required here, because
  // it lives outside this directory's TypeScript project.
  const { samples }: { samples: { id: string; text: string }[] } =
    require('../../markdown-editor/playground/samples');
  const sample = samples.find(({ id }) => id === 'large');
  if (!sample) throw new Error('The large Markdown sample is missing');
  const large = sample.text;
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeFocused();
    await setSource(mainWindow, large);
    await mainWindow.waitForTimeout(2_000);

    await mainWindow.evaluate(() => {
      const w = window as any;
      w.typing = { sync: [], frame: [], longTasks: [] };
      let inputStart = 0;
      window.addEventListener('beforeinput', () => (inputStart = performance.now()), true);
      window.addEventListener('beforeinput', () =>
        w.typing.sync.push(performance.now() - inputStart)
      );
      window.addEventListener(
        'keydown',
        (event) => {
          if (event.key.length !== 1 || event.metaKey) return;
          const start = performance.now();
          requestAnimationFrame(() => {
            const channel = new MessageChannel();
            channel.port1.onmessage = () => w.typing.frame.push(performance.now() - start);
            channel.port2.postMessage(0);
          });
        },
        true
      );
      new PerformanceObserver((list) =>
        w.typing.longTasks.push(...list.getEntries().map((entry) => entry.duration))
      ).observe({ type: 'longtask' });
    });

    const places = {
      start: () => editor.press('Meta+ArrowUp'),
      middle: () =>
        editor.evaluate((root) => {
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          const texts: Node[] = [];
          while (walker.nextNode()) texts.push(walker.currentNode);
          const selection = document.getSelection();
          if (!selection) throw new Error('The editor has no document selection');
          selection.collapse(texts[Math.floor(texts.length / 2)], 0);
        }),
      end: () => editor.press('Meta+ArrowDown'),
    };
    const results: Record<string, { sync: number; frame: number; longest: number }> = {};
    for (const [place, move] of Object.entries(places)) {
      await move();
      await mainWindow.waitForTimeout(500);
      await mainWindow.evaluate(() => {
        const { typing } = window as any;
        typing.sync.length = typing.frame.length = typing.longTasks.length = 0;
      });
      await mainWindow.keyboard.type(place[0].repeat(40), { delay: 50 });
      await mainWindow.waitForTimeout(500);
      const { sync, frame, longTasks } = await mainWindow.evaluate(() => (window as any).typing);
      expect(frame).toHaveLength(40);
      results[place] = {
        sync: percentile(sync, 0.95),
        frame: percentile(frame, 0.95),
        longest: Math.max(0, ...longTasks),
      };
    }
    console.log('150 KB typing p95', JSON.stringify(results));

    // The host received every keystroke.
    const source = await sessionSource(mainWindow);
    if (source === null) throw new Error('The draft has no Markdown source');
    expect(source.length).toBe(large.length + 120);
    expect(await sessionBody(mainWindow)).toContain('e'.repeat(40));
    for (const place of Object.keys(places)) {
      expect.soft(results[place].frame, `${place}: p95 to the next frame`).toBeLessThan(50);
      expect.soft(results[place].longest, `${place}: longest task`).toBeLessThanOrEqual(100);
    }
  } finally {
    await closeApp(electronApp, configDir);
  }
});
