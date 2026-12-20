const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
require('../app/node_modules/sucrase/register');
const { _electron: electron } = require('playwright');
const Database = require('better-sqlite3');
const { prepareTestConfigDir, waitForMainWindow } = require('../playwright/helpers');

const mode = process.argv[2];
if (!['off', 'on'].includes(mode)) {
  throw new Error('Pass off or on. Run from the checkout whose app you want to measure.');
}
const samples = Number(process.env.BENCH_SAMPLES || 25);
if (!Number.isSafeInteger(samples) || samples < 1) {
  throw new Error('BENCH_SAMPLES must be a positive integer.');
}
const enabled = mode === 'on';
const categories = {
  inbox: ['mail1-inbox'],
  unified: ['mail1-inbox', 'mail2-inbox'],
  custom: ['mail1-travel'],
  sent: ['mail1-sent'],
  overlap: ['mail1-travel', 'mail1-spain'],
};
const alternate = ['mail2-travel'];
const itemSelector = '.thread-list [role="option"]';
const viewportSelector = '.thread-list .scroll-region-content';

async function measureRender(page, ids, scroll = false) {
  return page.evaluate(
    async ({ ids, scroll, itemSelector, viewportSelector }) => {
      const {
        Actions,
        CategoryStore,
        FocusedPerspectiveStore,
        MailboxPerspective,
        QuerySubscriptionPool,
      } = window.$m;
      const firstRow = () => document.querySelector(itemSelector)?.id;
      const retained = () => QuerySubscriptionPool._subscriptions['thread-list']?._lastResult;
      const firstId = firstRow();
      const viewport = document.querySelector(viewportSelector);
      const firstHeight = viewport.scrollHeight;
      const firstEnd = retained().range().end;
      let advanced = false;
      const start = performance.now();

      if (scroll) {
        viewport.scrollTop = firstHeight;
      } else {
        const view = ids.map((id) =>
          CategoryStore.categories().find((category) => category.id === id)
        );
        Actions.focusMailboxPerspective(MailboxPerspective.forCategories(view));
      }

      return new Promise((resolve, reject) => {
        const nextFrame = () => {
          const result = retained();
          if (scroll && result?.range().end > firstEnd && viewport.scrollHeight > firstHeight) {
            if (!advanced) {
              advanced = true;
              viewport.scrollTop = firstHeight + 140;
            }
            const added = result.ids().slice(Math.max(0, firstEnd - result.range().start));
            if (added.some((id) => document.getElementById('list-item-' + id))) {
              return resolve(performance.now() - start);
            }
          } else if (!scroll && firstRow() !== firstId) {
            const current = FocusedPerspectiveStore.current()
              .categories()
              .map((category) => category.id);
            if (
              current.join('|') === ids.join('|') &&
              firstRow() === 'list-item-' + result?.ids()[0]
            ) {
              return resolve(performance.now() - start);
            }
          }

          if (performance.now() - start > 10_000) {
            return reject(
              new Error(`Timed out waiting for ${ids.join(', ')} ${scroll ? 'scroll' : 'open'}`)
            );
          }
          requestAnimationFrame(nextFrame);
        };
        requestAnimationFrame(nextFrame);
      });
    },
    { ids, scroll, itemSelector, viewportSelector }
  );
}

async function reportQueries(page, databasePath) {
  const queries = await page.evaluate((categories) => {
    const { CategoryStore, MailboxPerspective } = window.$m;
    return Object.entries(categories).flatMap(([name, ids]) => {
      const folders = ids.map((id) =>
        CategoryStore.categories().find((category) => category.id === id)
      );
      const base = MailboxPerspective.forCategories(folders).threads().query();
      return [
        ['open', 200, 0],
        ['scroll', 50, 200],
        ['deep', 200, 5000],
      ].map(([window, limit, offset]) => ({
        name,
        window,
        sql: base.clone().limit(limit).offset(offset).sql(),
      }));
    });
  }, categories);

  const db = new Database(databasePath, { readonly: true });
  try {
    db.pragma('main.cache_size = 20000');
    db.pragma('mmap_size = 2147418112');
    console.log(
      JSON.stringify({
        kind: 'fixture',
        sqlite: db.prepare('SELECT sqlite_version() AS version').get().version,
        ...db.prepare('SELECT count(*) AS threads, sum(starred) AS stars FROM Thread').get(),
      })
    );
    for (const query of queries) {
      const plan = db
        .prepare('EXPLAIN QUERY PLAN ' + query.sql)
        .all()
        .map((row) => row.detail);
      const stmt = db.prepare(query.sql);
      const elapsed = Array.from({ length: 50 }, () => {
        const start = performance.now();
        stmt.all();
        return performance.now() - start;
      });
      console.log(JSON.stringify({ kind: 'sqlite', mode, ...query, plan, elapsed }));
    }
  } finally {
    db.close();
  }
}

async function main() {
  const dir = prepareTestConfigDir({ accountCount: 2, threadCount: 150_000 });
  let app;
  try {
    const configPath = path.join(dir, 'config.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    config['*'].core.reading = { showStarredConversationsFirst: enabled };
    fs.writeFileSync(configPath, JSON.stringify(config));
    app = await electron.launch({
      args: [
        path.join(process.cwd(), 'app'),
        '--enable-logging',
        '--dev',
        '--config-dir-path',
        dir,
      ],
      env: { ...process.env, PLAYWRIGHT: '1' },
    });
    const page = await waitForMainWindow(app);
    await page.evaluate(() =>
      require('@electron/remote').getCurrentWindow().setContentSize(1440, 900)
    );
    await page.locator(itemSelector).first().waitFor();
    for (let sample = 0; sample < samples; sample++) {
      for (const [group, ids] of Object.entries(categories)) {
        await measureRender(page, alternate);
        const open = await measureRender(page, ids);
        // Stock pagination treats an underfilled page of overlapping categories as the last page.
        const scroll =
          !enabled && group === 'overlap' ? null : await measureRender(page, ids, true);
        console.log(JSON.stringify({ kind: 'render', mode, sample, group, open, scroll }));
      }
    }
    await reportQueries(page, path.join(dir, 'edgehill.db'));
  } finally {
    await app?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
