import { ElectronApplication, expect, test } from '@playwright/test';
import { rmSync } from 'fs';
import { closeApp, launchApp, openTestDB, prepareTestConfigDir } from '../helpers';

const categoryIds = ['mail1-travel', 'mail1-spain'];

for (const groupByConversation of [true, false]) {
  for (const starredFirst of [false, true]) {
    const mode = groupByConversation ? 'conversations' : 'messages';
    const order = starredFirst ? 'starred first' : 'date order';
    test(`overlapping categories page ${mode} in ${order} and keep the selection`, async () => {
      const threadCount = Number(process.env.MAILSPRING_SCROLL_THREADS || 1500);
      const dir = prepareTestConfigDir({ threadCount, groupByConversation });
      let electronApp: ElectronApplication | undefined;
      try {
        const db = openTestDB(dir);
        let expected: string[];
        try {
          const table = groupByConversation ? 'Thread' : 'Message';
          const date = groupByConversation ? 'lastMessageReceivedTimestamp' : 'date';
          const membership = groupByConversation
            ? 'ThreadCategory WHERE id = item.id AND inAllMail != 0 AND value IN (?, ?)'
            : 'MessageFolder WHERE messageId = item.id AND folderId IN (?, ?)';
          expected = db
            .prepare(
              `SELECT item.id FROM ${table} item WHERE EXISTS (SELECT 1 FROM ${membership})
               ORDER BY ${starredFirst ? 'item.starred > 0 DESC, ' : ''}item.${date} DESC, item.id ASC`
            )
            .pluck()
            .all(...categoryIds) as string[];
        } finally {
          db.close();
        }

        const app = await launchApp(dir);
        electronApp = app.electronApp;
        const page = app.mainWindow;
        const viewport = page.locator('.thread-list .scroll-region-content');
        await expect(viewport.getByRole('option').first()).toBeVisible();
        await page.evaluate(
          ({ categoryIds, starredFirst }) => {
            const { $m, AppEnv } = window as any;
            const categories = categoryIds.map((id) => $m.CategoryStore.byId('mail1', id));
            AppEnv.config.set('core.reading.showStarredConversationsFirst', starredFirst);
            $m.Actions.focusMailboxPerspective($m.MailboxPerspective.forCategories(categories));
          },
          { categoryIds, starredFirst }
        );

        const row = (id: string) => viewport.locator(`#list-item-${id}`);
        await expect(row(expected[0])).toBeVisible();
        await row(expected[1]).click();
        await expect(row(expected[1])).toHaveClass(/focused/);

        const loaded = () =>
          page.evaluate(() => {
            const { QuerySubscriptionPool } = (window as any).$m;
            const result = QuerySubscriptionPool._subscriptions['thread-list']._lastResult;
            return {
              start: result.range().start,
              end: result.range().end,
              ids: result.ids() as string[],
            };
          });
        for (let step = 0; step < 3; step++) {
          const before = await loaded();
          await viewport.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
          await expect.poll(async () => (await loaded()).end).toBeGreaterThan(before.end);
          const after = await loaded();
          expect(after.ids).toEqual(expected.slice(after.start, after.end));
          await expect
            .poll(async () => {
              const visible = await viewport.evaluate((el) => {
                const bounds = el.getBoundingClientRect();
                const rows = Array.from(el.querySelectorAll<HTMLElement>('[role="option"]'));
                const first = rows.find((item) => item.getBoundingClientRect().bottom > bounds.top);
                if (!first) return null;
                return { id: first.id, offset: Math.floor(el.scrollTop / first.offsetHeight) };
              });
              return visible && visible.id === `list-item-${expected[visible.offset]}`;
            })
            .toBe(true);
        }

        await viewport.evaluate((el) => {
          el.scrollTop = 0;
        });
        await expect(row(expected[0])).toBeInViewport();
        await expect(row(expected[1])).toHaveClass(/focused/);
      } finally {
        if (electronApp) {
          await closeApp(electronApp, dir);
        } else {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    });
  }
}
