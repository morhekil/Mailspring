import { ElectronApplication, expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import { rmSync } from 'fs';
import path from 'path';
import { closeApp, launchApp, prepareTestConfigDir } from '../helpers';

declare const AppEnv: { config: { set(key: string, value: boolean): void } };

type PageRead = { start: number; end: number; ms?: number; finished: boolean };
type VisibleRows = { ids: string[]; start: number; end: number };

for (const starredFirst of [false, true]) {
  test(`All Inboxes keeps rows on rapid scroll reversal (${starredFirst ? 'starred first' : 'date order'})`, async () => {
    const threadCount = Number(process.env.MAILSPRING_SCROLL_THREADS || 1500);
    const dir = prepareTestConfigDir({ accountCount: 3, threadCount });
    let electronApp: ElectronApplication | undefined;
    try {
      const db = new Database(path.join(dir, 'edgehill.db'), { readonly: true });
      let orderedIds: string[];
      try {
        orderedIds = db
          .prepare(
            `SELECT m.id FROM Message m JOIN MessageFolder f ON f.messageId = m.id
           WHERE f.folderId = m.accountId || '-inbox'
           ORDER BY ${starredFirst ? 'm.starred DESC, ' : ''}m.date DESC, m.id ASC`
          )
          .pluck()
          .all() as string[];
      } finally {
        db.close();
      }

      const app = await launchApp(dir);
      electronApp = app.electronApp;
      const page = app.mainWindow;
      await page.evaluate((enabled) => {
        AppEnv.config.set('core.reading.showStarredConversationsFirst', enabled);
      }, starredFirst);
      const viewport = page.locator('.thread-list .scroll-region-content');
      await expect(viewport.getByRole('option').first()).toHaveAttribute(
        'id',
        `list-item-${orderedIds[0]}`
      );

      await viewport.evaluate((el) => {
        const { DatabaseStore, FocusedPerspectiveStore, QuerySubscriptionPool } = (window as any)
          .$m;
        const categories = FocusedPerspectiveStore.current().categories();
        if (
          categories.length !== 3 ||
          !categories.every((folder: { role: string }) => folder.role === 'inbox')
        ) {
          throw new Error('Expected all three synthetic Inboxes');
        }
        const probe = {
          reads: [] as PageRead[],
          holding: false,
          release: () => {},
          rows: () => {
            const height = el.querySelector('.list-item')?.getBoundingClientRect().height;
            const bounds = el.getBoundingClientRect();
            const ids = Array.from(el.querySelectorAll<HTMLElement>('.list-item'))
              .filter((row) => {
                const rect = row.getBoundingClientRect();
                return rect.bottom > bounds.top && rect.top < bounds.bottom;
              })
              .sort((a, b) => a.offsetTop - b.offsetTop)
              .map((row) => row.id.replace('list-item-', ''));
            return {
              ids,
              start: height ? Math.floor(el.scrollTop / height) : 0,
              end: height ? Math.ceil((el.scrollTop + el.clientHeight) / height) : 0,
            };
          },
          loaded: () => QuerySubscriptionPool._subscriptions['thread-list']._lastResult.range().end,
        };
        const held = new Promise<void>((resolve) => {
          probe.release = resolve;
        });
        const run = DatabaseStore.run;
        DatabaseStore.run = async function (
          query: {
            objectClass(): string;
            range(): { start: number; end: number; isInfinite(): boolean };
          },
          options: unknown
        ) {
          if (query.objectClass() !== 'Message' || query.range().isInfinite()) {
            return run.call(this, query, options);
          }
          const { start, end } = query.range();
          const entry: PageRead = { start, end, finished: false };
          probe.reads.push(entry);
          const now = performance.now();
          const result = await run.call(this, query, options);
          entry.ms = performance.now() - now;
          if (probe.holding) await held;
          entry.finished = true;
          return result;
        };
        (window as any).scrollProbe = probe;
      });

      const visibleRows = (): Promise<VisibleRows> =>
        page.evaluate(() => (window as any).scrollProbe.rows());
      const expectCorrectRows = async () => {
        await expect
          .poll(async () => {
            const { ids, start, end } = await visibleRows();
            const expected = orderedIds.slice(start, end);
            return (
              ids.length > 0 &&
              ids.length === expected.length &&
              ids.every((id, index) => id === expected[index])
            );
          })
          .toBe(true);
      };
      const loadedEnd = () => page.evaluate(() => (window as any).scrollProbe.loaded());
      const scrollToEdge = () =>
        viewport.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
      const loadNextPage = async () => {
        const end = await loadedEnd();
        await scrollToEdge();
        await expect.poll(loadedEnd).toBeGreaterThan(end);
        await expectCorrectRows();
      };
      for (let step = 0; step < 4; step++) {
        await loadNextPage();
      }

      const measure = process.env.MAILSPRING_SCROLL_MEASURE === '1';
      const heldAfter = await page.evaluate((measure) => {
        const probe = (window as any).scrollProbe;
        probe.holding = !measure;
        return probe.reads.length;
      }, measure);
      await scrollToEdge();
      await page.waitForFunction(
        (count) => (window as any).scrollProbe.reads.length > count,
        heldAfter
      );
      const sample = await viewport.evaluate(async (el, measure) => {
        const probe = (window as any).scrollProbe;
        const start = performance.now();
        const previousTop = el.scrollTop;
        el.scrollTop = 0;
        let blankFrames = 0;
        let firstVisibleMs: number | undefined;
        for (
          let frame = 0;
          frame < 12 ||
          (measure && firstVisibleMs === undefined && performance.now() - start < 1500);
          frame++
        ) {
          await new Promise<number>(requestAnimationFrame);
          if (probe.rows().ids.length) {
            firstVisibleMs ??= performance.now() - start;
          } else {
            blankFrames++;
          }
        }
        probe.release();
        return { previousTop, blankFrames, firstVisibleMs, sampledMs: performance.now() - start };
      }, measure);
      await page.waitForFunction(() => {
        const { $m, scrollProbe } = window as any;
        return (
          scrollProbe.reads.every((read: PageRead) => read.finished) &&
          !$m.QuerySubscriptionPool._subscriptions['thread-list']._updateInFlight
        );
      });
      await expectCorrectRows();
      await expect(viewport.getByRole('option').first()).toHaveAttribute(
        'id',
        `list-item-${orderedIds[0]}`
      );
      console.log(
        'inbox-scroll',
        JSON.stringify({
          threadCount,
          starredFirst,
          ...sample,
          reads: await page.evaluate(() => (window as any).scrollProbe.reads),
        })
      );
      if (!measure) {
        expect(sample.blankFrames).toBeLessThanOrEqual(1);
        for (let step = 0; step < 8; step++) {
          await loadNextPage();
        }
        const cached = await page.evaluate(() => {
          const { QuerySubscriptionPool } = (window as any).$m;
          const rows = QuerySubscriptionPool._subscriptions['thread-list']._lastResult;
          return { start: rows.range().start, count: rows.modelCacheCount() };
        });
        expect(cached.start).toBeGreaterThan(0);
        expect(cached.count).toBeLessThanOrEqual(400);
      }
    } finally {
      if (electronApp) {
        await closeApp(electronApp, dir);
      } else {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
}
