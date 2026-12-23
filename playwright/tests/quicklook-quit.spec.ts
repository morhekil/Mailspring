import { expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { launchApp, prepareTestConfigDir } from '../helpers';

test.skip(process.platform !== 'darwin', 'Quick Look thumbnails use macOS qlmanage');

test('quitting with an active attachment thumbnail closes Electron and its pipes', async ({}, info) => {
  const configDir = prepareTestConfigDir({ threadCount: 2 });
  const name = 'Pasted File';
  const fileId = 'quick-look-attachment';
  const filePath = path.join(configDir, 'files', 'qu', 'ic', fileId, name);
  const attachment = {
    id: fileId,
    filename: name,
    contentType: 'application/octet-stream',
    size: 20,
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, 'Synthetic attachment');
  const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
  db.prepare("UPDATE Message SET data = json_set(data, '$.files', json(?)) WHERE id = ?").run(
    JSON.stringify([attachment]),
    'message-000001'
  );
  db.close();

  const worker = () =>
    execFileSync('/bin/ps', ['-ax', '-o', 'pid=,ppid=,state=,command='], { encoding: 'utf8' })
      .split('\n')
      .find((line) => line.includes('/usr/bin/qlmanage -t ') && line.endsWith(filePath))
      ?.trim();

  const { electronApp, mainWindow } = await launchApp(configDir);
  const electronProcess = electronApp.process();
  let pipesClosed = false;
  electronProcess.once('close', () => {
    pipesClosed = true;
  });
  let close: Promise<void> | undefined;
  let pid: number | undefined;
  try {
    await electronApp.evaluate(({ app }, logPath) => {
      const fs = process.getBuiltinModule('node:fs')!;
      app.on('before-quit', () => fs.appendFileSync(logPath, 'before-quit\n'));
      app.on('will-quit', () => fs.appendFileSync(logPath, 'will-quit\n'));
      app.on('quit', () => fs.appendFileSync(logPath, 'quit\n'));
      process.on('exit', () => fs.appendFileSync(logPath, 'Node exit\n'));
    }, info.outputPath('lifecycle.txt'));

    await mainWindow
      .locator('.thread-list .list-item')
      .filter({ hasText: 'thread-000001' })
      .click();
    await expect(mainWindow.locator('.nylas-attachment-item')).toContainText(name);
    let active: string | undefined;
    await expect.poll(() => (active = worker()), { intervals: [25, 50, 100] }).toBeDefined();
    pid = Number(active!.split(/\s+/)[0]);
    // Keep the real worker in flight until quit, even if Quick Look would return promptly.
    process.kill(pid, 'SIGSTOP');
    fs.writeFileSync(info.outputPath('worker-before-quit.txt'), `${active}\n`);

    close = electronApp.close();
    await expect.poll(() => electronProcess.exitCode).toBe(0);
    fs.writeFileSync(
      info.outputPath('after-electron-exit.json'),
      JSON.stringify({ worker: worker() ?? null, pipesClosed })
    );
    await expect.poll(worker).toBeUndefined();
    await expect.poll(() => pipesClosed).toBe(true);
    await close;
  } finally {
    // A failing run may leave the stopped worker behind. Only signal this fixture's worker.
    if (pid && worker()?.startsWith(`${pid} `)) process.kill(pid, 'SIGKILL');
    try {
      await (close ?? electronApp.close());
    } finally {
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  }
});
