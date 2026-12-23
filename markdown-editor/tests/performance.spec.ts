/*
 * Performance and source-fidelity tests (T4.3, T10.2–T10.4).
 *
 * T10.2 methodology — selectionchange script cost + forced layout:
 *   A capture-phase selectionchange listener (registered before the editor's) starts the
 *   clock. A bubble-phase listener registered HERE, after window.harness.mount(), stops it.
 *   Because listeners on the same target fire in registration order, the stop listener runs
 *   after the editor's own readSelection → reveal() handler.
 *   queueMicrotask is NOT used: the browser drains microtasks after each individual listener
 *   returns during dispatch, so a queueMicrotask in the capture listener would fire before
 *   the editor's bubble listener — measuring nothing useful.
 *   A second value is recorded after reading document.body.offsetHeight to include forced
 *   style recalc and layout. The plan says "marker visibility", which requires layout. Both
 *   values are logged; the gate uses the total (script + layout).
 *
 * T10.4 methodology — keydown → painted frame (rAF + MessageChannel):
 *   On each printable keydown performance.now() is captured (this excludes input delay).
 *   Inside the rAF callback a MessageChannel message is posted; its handler records elapsed
 *   time. The post-message fires after the browser has committed the frame. A plain rAF fires
 *   before layout and paint and reads too low.
 *   40 keystrokes per position (120 total), 50 ms apart. p95 index = floor(40*0.95) = 38
 *   (not the max). The gap ensures each key's rAF+MessageChannel fires before the next key.
 *
 * T10.3: longtask only — no key timing needed.
 *
 * Tests mount on harness.html (not the playground) to avoid the inspector's 100 ms debounce.
 *
 * Run this suite alone for comparable numbers:
 *   npm run test:browser -- tests/performance.spec.ts
 * Resource contention inflates both script and layout times significantly.
 *
 * Baselines (Apple M2, 2026-12-22, build 382be6f0b, load avg ~24, --workers=1):
 *   T10.2 handler p95:          3.5 ms — plan target: 8 ms ✓
 *   T10.2 handler+layout p95:   3.8 ms — plan target: 8 ms ✓
 *   T10.4 start p95:           36.2 ms — plan target: 50 ms ✓
 *   T10.4 middle p95:          30.5 ms — plan target: 50 ms ✓
 *   T10.4 end p95:             28.4 ms — plan target: 50 ms ✓
 *   T10.4 longtasks>100ms:      0 — target met ✓
 */

import { expect, test, type Page } from '@playwright/test';
import { samples } from '../playground/samples.ts';

// Each test is wrapped in its own describe with mode:'serial' so it runs in a single
// worker and is never retried after failure. Using separate describes (rather than one
// file-level serial block) means a failure in T10.2 does not skip T10.3 or T10.4.
// For reproducible numbers run this file alone: npm run test:browser -- tests/performance.spec.ts

const large = samples.find((s) => s.id === 'large')!.text;
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const body = (page: Page) => page.getByRole('textbox', { name: 'Message body' });

function p95(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.95)];
}

/** Mounts the 150 KB fixture in harness.html and waits one frame for initial layout. */
async function mountLarge(page: Page) {
  await page.goto('/harness.html');
  await page.evaluate((source) => {
    (window as any).testEditor = window.harness.mount(
      document.querySelector<HTMLElement>('#host')!,
      {
        source,
        label: 'Message body',
        spellcheck: false,
        readOnly: false,
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        onChange: () => {},
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        onFiles: () => {},
      }
    );
  }, large);
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
  await body(page).focus();
}

/**
 * T10.2: measures the editor's synchronous selectionchange work per cursor move.
 *
 * Stop point: a bubble-phase selectionchange listener registered HERE, after the editor is
 * mounted. Listeners on the same target run in registration order, so it fires after the
 * editor's own readSelection → reveal() handler. This correctly spans the reveal DOM work.
 *
 * queueMicrotask is NOT used: the browser drains the microtask queue after each individual
 * listener returns, not after the full dispatch, so a queueMicrotask in the capture listener
 * fires before the editor's bubble listener — measuring nothing useful.
 *
 * This observer must be injected AFTER window.harness.mount() so its stop listener is
 * registered after the editor's selectionchange listener.
 */
async function injectCursorObserver(page: Page) {
  await page.evaluate(() => {
    (window as any).__timings = [];
    (window as any).__timingsLayout = [];
    (window as any).__longtasks = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) (window as any).__longtasks.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });

    let t0 = 0;
    let pending = false;

    document.addEventListener(
      'keydown',
      (event) => {
        if (!event.key.startsWith('Arrow') || event.metaKey || event.ctrlKey || event.shiftKey)
          return;
        pending = true;
      },
      { capture: true }
    );

    // Start the clock just before the editor's selectionchange listener.
    document.addEventListener(
      'selectionchange',
      () => {
        if (!pending) return;
        pending = false;
        t0 = performance.now();
      },
      { capture: true }
    );

    // Stop the clock after the editor's selectionchange listener (registered after mount).
    // Also force style recalc and layout to get the full marker-visibility cost.
    document.addEventListener('selectionchange', () => {
      if (!t0) return;
      const handler = performance.now() - t0;
      void document.body.offsetHeight; // forces style + layout
      (window as any).__timings.push(handler);
      (window as any).__timingsLayout.push(performance.now() - t0);
      t0 = 0;
    });
  });
}

/**
 * T10.3: longtask-only observer (no key timing needed for the scroll test).
 */
async function injectLongtaskObserver(page: Page) {
  await page.evaluate(() => {
    (window as any).__longtasks = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) (window as any).__longtasks.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
}

/**
 * Measures keydown-to-painted-frame latency for printable characters or Enter.
 * Uses rAF + MessageChannel so the timer stops after the browser has committed
 * the frame (a plain rAF fires before layout and paint, reading too low).
 *
 * window.__setGroup('start'|'middle'|'end') buckets timings by cursor position.
 * All timings also accumulate in __timings.
 */
async function injectTypingObserver(page: Page, key?: 'Enter') {
  await page.evaluate((key) => {
    (window as any).__timings = [];
    (window as any).__timingsByGroup = {} as Record<string, number[]>;
    (window as any).__group = null as string | null;
    (window as any).__setGroup = (g: string | null) => {
      (window as any).__group = g;
      if (g && !(window as any).__timingsByGroup[g]) (window as any).__timingsByGroup[g] = [];
    };
    (window as any).__longtasks = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) (window as any).__longtasks.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.metaKey || event.ctrlKey || (key ? event.key !== key : event.key.length !== 1))
          return;
        const start = performance.now();
        const group = (window as any).__group as string | null;
        requestAnimationFrame(() => {
          const mc = new MessageChannel();
          mc.port1.onmessage = () => {
            const t = performance.now() - start;
            (window as any).__timings.push(t);
            if (group) (window as any).__timingsByGroup[group].push(t);
          };
          mc.port2.postMessage(null);
        });
      },
      { capture: true }
    );
  }, key);
}

async function collectTimings(page: Page) {
  await page.waitForTimeout(100);
  return {
    timings: await page.evaluate<number[]>(() => (window as any).__timings),
    timingsLayout: await page.evaluate<number[]>(() => (window as any).__timingsLayout ?? []),
    longtasks: await page.evaluate<number[]>(() => (window as any).__longtasks),
  };
}

test.describe('T4.3', () => {
  test.describe.configure({ mode: 'serial' });
  test('cursor navigation and selection do not modify the source', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/#large');
    await page.waitForFunction(() => !!(window as any).playground?.editor);

    const original = await page.evaluate<string>(
      () => (window as any).playground.editor.getDocument().source
    );

    await body(page).focus();
    await page.keyboard.press(`${mod}+ArrowUp`);

    // Navigate by line through one full everyElement cycle to touch all element types.
    for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowDown');

    // Selection navigation: extend and collapse.
    for (let i = 0; i < 15; i++) await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+End');
    await page.keyboard.press('Shift+Home');
    await page.keyboard.press('ArrowRight');

    // Horizontal navigation through a line.
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('End');
    await page.keyboard.press('Home');

    const after = await page.evaluate<string>(
      () => (window as any).playground.editor.getDocument().source
    );
    expect(after).toBe(original);
  });
});

test.describe('T10.2', () => {
  test.describe.configure({ mode: 'serial' });
  test('cursor move updates marker visibility in under 8 ms at p95', async ({ page }) => {
    test.setTimeout(60_000);
    await mountLarge(page);

    // The fixture starts with "# Heading one". Placing the cursor there triggers reveal
    // and must produce at least one .md-on element (the # syntax span).
    await page.keyboard.press(`${mod}+ArrowUp`);
    const mdOnAtHeading = await page.evaluate(() => document.querySelectorAll('.md-on').length);
    expect(mdOnAtHeading, 'markers revealed when cursor is on heading').toBeGreaterThan(0);

    await injectCursorObserver(page);

    // 60 cursor moves through the document, covering headings, inline formatting, links,
    // list items, blockquotes, tables and plain paragraphs.
    for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowDown');

    const { timings, timingsLayout } = await collectTimings(page);
    expect(timings.length, 'timing samples collected').toBeGreaterThan(0);

    const handlerP95 = p95(timings);
    const totalP95 = p95(timingsLayout);
    console.log(
      `T10.2 cursor-move handler p95: ${handlerP95.toFixed(1)} ms, ` +
        `handler+layout p95: ${totalP95.toFixed(1)} ms (${timings.length} samples)`
    );
    expect(totalP95).toBeLessThan(8);
  });
});

test.describe('T10.3', () => {
  test.describe.configure({ mode: 'serial' });
  test('scrolling the 150 KB document produces no long task over 100 ms', async ({ page }) => {
    test.setTimeout(60_000);
    await mountLarge(page);
    await injectLongtaskObserver(page);

    // In harness.html the document scrolls; scroll top-to-bottom one viewport at a time.
    await page.evaluate(async () => {
      const target = document.documentElement;
      target.scrollTop = 0;
      const step = Math.max(window.innerHeight - 50, 100);
      for (let pos = step; pos < target.scrollHeight; pos += step) {
        target.scrollTop = pos;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
    });

    const { longtasks } = await collectTimings(page);
    const over100 = longtasks.filter((ms) => ms > 100);
    if (longtasks.length > 0) {
      console.log(
        `T10.3 scroll longtasks: max ${Math.max(...longtasks).toFixed(1)} ms, ` +
          `${longtasks.length} total tasks > 50 ms`
      );
    }
    expect(over100, 'tasks over 100 ms during scroll').toEqual([]);
  });
});

test.describe('T10.4', () => {
  test.describe.configure({ mode: 'serial' });
  test('typing at the start, middle and end of a 150 KB document stays under 50 ms p95', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await mountLarge(page);
    await injectTypingObserver(page);

    // Type at the start of the document. 40 chars with 50 ms between each ensures each
    // key's rAF+MessageChannel fires before the next keystroke, keeping timers independent.
    await page.evaluate(() => (window as any).__setGroup('start'));
    await page.keyboard.press(`${mod}+ArrowUp`);
    await page.keyboard.type('a'.repeat(40), { delay: 50 });

    // Type at the end.
    await page.evaluate(() => (window as any).__setGroup('end'));
    await page.keyboard.press(`${mod}+ArrowDown`);
    await page.keyboard.type('b'.repeat(40), { delay: 50 });

    // Place the cursor at the middle text node, then type.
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
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      (window as any).__setGroup('middle');
    });
    await page.keyboard.type('c'.repeat(40), { delay: 50 });

    const { longtasks } = await collectTimings(page);
    const groups = await page.evaluate<Record<string, number[]>>(
      () => (window as any).__timingsByGroup
    );

    const startP95 = p95(groups.start ?? []);
    const midP95 = p95(groups.middle ?? []);
    const endP95 = p95(groups.end ?? []);
    const over100 = longtasks.filter((ms) => ms > 100);

    console.log(
      `T10.4 typing p95 — start: ${startP95.toFixed(1)} ms, ` +
        `middle: ${midP95.toFixed(1)} ms, end: ${endP95.toFixed(1)} ms; ` +
        `longtasks > 100 ms: ${over100.length}`
    );

    // Correctness: every typed run must be committed synchronously to the document source.
    // These run before the timing gate so they always execute regardless of latency.
    const finalSource = await page.evaluate<string>(
      () => (window as any).testEditor.getDocument().source
    );
    expect(finalSource, 'start-position chars committed').toContain('a'.repeat(40));
    expect(finalSource, 'end-position chars committed').toContain('b'.repeat(40));
    expect(finalSource, 'middle-position chars committed').toContain('c'.repeat(40));

    expect(startP95, 'start-of-document p95').toBeLessThan(50);
    expect(midP95, 'middle-of-document p95').toBeLessThan(50);
    expect(endP95, 'end-of-document p95').toBeLessThan(50);
    expect(over100, 'tasks over 100 ms during typing').toEqual([]);
  });
});

test.describe('Enter latency', () => {
  test.describe.configure({ mode: 'serial' });
  test('measures Enter in a 150 KB document', async ({ page }) => {
    const sampleCount = 40;
    await mountLarge(page);
    await page.keyboard.press(`${mod}+ArrowUp`);
    await injectTypingObserver(page, 'Enter');

    const source = () =>
      page.evaluate<string>(() => (window as any).testEditor.getDocument().source);
    for (let i = 0; i < sampleCount; i++) {
      await page.keyboard.press('Enter');
      await expect
        .poll(() => page.evaluate<number>(() => (window as any).__timings.length))
        .toBe(i + 1);
      expect(await source()).toBe(`\n${large}`);
      // Each Enter starts from the same source and caret position.
      await page.keyboard.press(`${mod}+z`);
      expect(await source()).toBe(large);
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      );
    }

    const { timings } = await collectTimings(page);
    expect(timings).toHaveLength(sampleCount);
    const sorted = [...timings].sort((a, b) => a - b);
    const median = (sorted[sampleCount / 2 - 1] + sorted[sampleCount / 2]) / 2;
    console.log(
      `Enter: median ${median.toFixed(1)} ms, p95 ${p95(timings).toFixed(1)} ms, ` +
        `max ${sorted.at(-1)!.toFixed(1)} ms (${sampleCount} samples)`
    );
  });
});
