/*
 * Performance and source-fidelity tests for cursor navigation and typing.
 *
 * Timing methodology: a keydown listener (capture phase) records performance.now() before
 * the editor processes the event. One requestAnimationFrame later records the frame time.
 * This measures key-to-frame latency: editor work plus browser layout and paint setup.
 *
 * Long tasks are monitored with PerformanceObserver type 'longtask', which captures JS
 * tasks exceeding 50 ms. Tests assert the stricter 100 ms ceiling from the plan.
 *
 * Measurement guidance: run on a quiescent machine with no background compilation,
 * screen recording or large downloads. VMs and CI runners add 10–20 ms of scheduling
 * jitter and may exceed targets; record the build identifier, host OS and CPU alongside
 * every candidate run. The 'large' sample is roughly 150 KB of repeated every-element
 * Markdown and exercises all parsing paths on each keystroke.
 */

import { expect, test, type Page } from '@playwright/test';

const body = (page: Page) => page.getByRole('textbox', { name: 'Message body' });
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function editorReady(page: Page): Promise<boolean> {
  return page.evaluate(() => typeof (window as any).playground?.editor?.getDocument === 'function');
}

/** Injects a keydown→rAF timing collector and a longtask observer into the page. */
async function injectObservers(page: Page) {
  await page.evaluate(() => {
    (window as any).__timings = [];
    (window as any).__longtasks = [];

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        (window as any).__longtasks.push(entry.duration);
      }
    }).observe({ type: 'longtask', buffered: false });

    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key.length !== 1 && !event.key.startsWith('Arrow')) return;
        const start = performance.now();
        requestAnimationFrame(() => {
          (window as any).__timings.push(performance.now() - start);
        });
      },
      true
    );
  });
}

async function collectTimings(page: Page) {
  await page.waitForTimeout(100);
  const timings = await page.evaluate<number[]>(() => (window as any).__timings);
  const longtasks = await page.evaluate<number[]>(() => (window as any).__longtasks);
  return { timings, longtasks };
}

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.95)];
}

test('T4.3 cursor navigation and selection do not modify the source', async ({ page }) => {
  await page.goto('/#large');
  test.skip(!(await editorReady(page)), 'editor.ts not yet built');

  const original = await page.evaluate<string>(
    () => (window as any).playground.editor.getDocument().source
  );

  await body(page).focus();
  await page.keyboard.press(`${mod}+ArrowUp`);

  // Navigate by line through one full everyElement cycle to touch all element types.
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('ArrowDown');
  }

  // Selection navigation: extend and collapse.
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Shift+ArrowDown');
  }
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('ArrowRight');

  // Horizontal navigation through a line.
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('ArrowRight');
  }
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('ArrowLeft');
  }

  await page.keyboard.press('End');
  await page.keyboard.press('Home');

  const after = await page.evaluate<string>(
    () => (window as any).playground.editor.getDocument().source
  );
  expect(after).toBe(original);
});

test('T10.2 cursor move updates marker visibility in under 8 ms at p95', async ({ page }) => {
  await page.goto('/#large');
  test.skip(!(await editorReady(page)), 'editor.ts not yet built');

  await injectObservers(page);

  await body(page).focus();
  await page.keyboard.press(`${mod}+ArrowUp`);

  // 60 cursor moves through the document, covering all element types.
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('ArrowDown');
  }

  const { timings } = await collectTimings(page);
  expect(timings.length, 'timing samples collected').toBeGreaterThan(0);

  const result = p95(timings);
  // Record for the report; the target is under 8 ms at p95.
  console.log(`T10.2 cursor-move p95: ${result.toFixed(1)} ms (${timings.length} samples)`);
  expect(result).toBeLessThan(8);
});

test('T10.3 scrolling the 150 KB document produces no long task over 100 ms', async ({ page }) => {
  await page.goto('/#large');
  test.skip(!(await editorReady(page)), 'editor.ts not yet built');

  await injectObservers(page);

  // Scroll from top to bottom one viewport at a time, waiting one frame each step.
  await page.evaluate(async () => {
    const surface = document.querySelector<HTMLElement>('#surface')!;
    const target =
      surface.scrollHeight > surface.clientHeight ? surface : document.documentElement;
    const step = Math.max(target.clientHeight - 50, 100);
    target.scrollTop = 0;
    for (let pos = step; pos < target.scrollHeight; pos += step) {
      target.scrollTop = pos;
      await new Promise<void>((resolve) => requestAnimationFrame(resolve));
    }
  });

  const { longtasks } = await collectTimings(page);
  const over100 = longtasks.filter((ms) => ms > 100);
  if (longtasks.length > 0) {
    console.log(
      `T10.3 longtasks during scroll: max ${Math.max(...longtasks).toFixed(1)} ms, ` +
        `${longtasks.length} total tasks > 50 ms`
    );
  }
  expect(over100, 'tasks over 100 ms').toEqual([]);
});

test('T10.4 typing at the start, middle and end of a 150 KB document stays under 50 ms p95', async ({
  page,
}) => {
  await page.goto('/#large');
  test.skip(!(await editorReady(page)), 'editor.ts not yet built');

  await injectObservers(page);

  await body(page).focus();

  // Type at the start of the document.
  await page.keyboard.press(`${mod}+ArrowUp`);
  await page.keyboard.type('aaa');

  // Type at the end of the document.
  await page.keyboard.press(`${mod}+ArrowDown`);
  await page.keyboard.type('bbb');

  // Place the cursor at the middle text node and type there.
  await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[role=textbox]')!;
    root.focus();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const all: Text[] = [];
    while (walker.nextNode()) all.push(walker.currentNode as Text);
    const mid = all[Math.floor(all.length / 2)];
    const range = document.createRange();
    range.setStart(mid, 0);
    range.collapse(true);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.keyboard.type('ccc');

  const { timings, longtasks } = await collectTimings(page);
  expect(timings.length, 'timing samples collected').toBeGreaterThan(0);

  const result = p95(timings);
  const over100 = longtasks.filter((ms) => ms > 100);

  console.log(
    `T10.4 typing p95: ${result.toFixed(1)} ms (${timings.length} samples); ` +
      `longtasks > 100 ms: ${over100.length}`
  );

  expect(result).toBeLessThan(50);
  expect(over100, 'tasks over 100 ms during typing').toEqual([]);
});
