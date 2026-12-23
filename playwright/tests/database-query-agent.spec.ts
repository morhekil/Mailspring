import { expect, Page, test } from '@playwright/test';
import fs from 'node:fs';
import { launchApp, prepareTestConfigDir, threads } from '../helpers';

declare const AppEnv: { reload(): void };

const readOffRenderer = (page: Page) =>
  page.evaluate(async () => {
    const { DatabaseStore } = (window as any).$m;
    const { results, agentTime } = await DatabaseStore._executeInBackground(
      'SELECT id FROM Message ORDER BY id LIMIT 1',
      []
    );
    return { id: results?.[0]?.id, agentTime, pid: DatabaseStore._agent?.pid };
  });

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}

test('background reads reuse the idle agent and release it on reload and quit', async () => {
  const dir = prepareTestConfigDir();
  let app: Awaited<ReturnType<typeof launchApp>> | undefined;
  let close: Promise<void> | undefined;
  try {
    app = await launchApp(dir);
    const { mainWindow: page, electronApp } = app;
    const electronProcess = electronApp.process();
    await expect(threads(page).first()).toBeVisible();
    const first = await readOffRenderer(page);
    expect(first).toMatchObject({ id: 'message-000000', pid: expect.any(Number) });
    expect(first.agentTime).toBeGreaterThanOrEqual(0);

    // Cross the old five-second idle cutoff.
    await new Promise((resolve) => setTimeout(resolve, 5500));
    const afterIdle = await readOffRenderer(page);
    expect.soft(afterIdle.pid).toBe(first.pid);
    expect(afterIdle.agentTime).toBeGreaterThanOrEqual(0);

    await Promise.all([
      page.waitForEvent('domcontentloaded'),
      page
        .evaluate(() => AppEnv.reload())
        .catch((error) => {
          if (!String(error).includes('Execution context was destroyed')) throw error;
        }),
    ]);
    await expect.poll(() => isRunning(afterIdle.pid), { timeout: 2500 }).toBe(false);
    await expect(threads(page).first()).toBeVisible();
    const afterReload = await readOffRenderer(page);
    expect(afterReload).toMatchObject({ id: first.id, pid: expect.any(Number) });
    expect(afterReload.pid).not.toBe(afterIdle.pid);
    expect(afterReload.agentTime).toBeGreaterThanOrEqual(0);

    close = electronApp.close();
    await close;
    await expect.poll(() => electronProcess.exitCode).toBe(0);
    await expect.poll(() => isRunning(afterReload.pid), { timeout: 2500 }).toBe(false);
  } finally {
    try {
      if (app) await (close ?? app.electronApp.close());
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
