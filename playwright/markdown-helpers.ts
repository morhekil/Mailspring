import { ElectronApplication, expect, Locator, Page } from '@playwright/test';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { prepareTestConfigDir } from './helpers';

export const markdownEditor = (page: Page) => page.getByRole('textbox', { name: 'Message body' });

/** The frame under the editor that shows the signature and the quoted message. */
export const QUOTE_FRAME = 'iframe[title="Signature and quoted message"]';
export const quoteFrame = (page: Page) => page.frameLocator(QUOTE_FRAME);

/**
 * The draft of the composer in this window. The main window also keeps the sessions of drafts
 * it popped out earlier, so there it is the one opened last.
 */
function sessionValue(page: Page, key: 'markdownSource' | 'body' | 'files'): Promise<any> {
  return page.evaluate((key) => {
    const app = window as any;
    const sessions = app.$m.DraftStore._draftSessions;
    const id = app.AppEnv.getWindowProps().headerMessageId || Object.keys(sessions).pop();
    if (key === 'markdownSource') return sessions[id].markdownSource;
    if (key === 'body') return sessions[id].draft().body;
    return sessions[id].draft().files.map((file) => file.filename);
  }, key);
}

export const sessionSource = (page: Page): Promise<string> => sessionValue(page, 'markdownSource');
export const sessionBody = (page: Page): Promise<string> => sessionValue(page, 'body');
export const draftFiles = (page: Page): Promise<string[]> => sessionValue(page, 'files');

/** Send parses the body into a DOM and serialises it again, which respells void elements. */
export function asSent(page: Page, html: string): Promise<string> {
  return page.evaluate((html) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    return root.innerHTML;
  }, html);
}

/** A synthetic clipboard, so that the system clipboard stays untouched. */
export async function paste(target: Locator, data: Record<string, string>) {
  await target.evaluate((element, entries) => {
    const clipboardData = new DataTransfer();
    for (const [type, value] of Object.entries(entries)) clipboardData.setData(type, value);
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    );
  }, data);
}

/** Replaces the whole draft, keeping every character of `text`. */
export async function setSource(page: Page, text: string) {
  const editor = markdownEditor(page);
  await editor.focus();
  await editor.press('Meta+a');
  if (text) await paste(editor, { 'text/plain': text });
  else await editor.press('Backspace');
}

/** Pastes or drops a file from disk, as Chromium delivers one that has a path. */
export async function deliverFile(target: Locator, type: 'paste' | 'drop', filePath: string) {
  const page = target.page();
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'e2e-file';
    document.body.append(input);
  });
  await page.locator('#e2e-file').setInputFiles(filePath);
  await target.evaluate((element, type) => {
    const input = document.getElementById('e2e-file') as HTMLInputElement;
    const transfer = new DataTransfer();
    transfer.items.add(input.files[0]);
    input.remove();
    const box = element.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, clientX: box.left + 12, clientY: box.top + 12 };
    element.dispatchEvent(
      type === 'paste'
        ? new ClipboardEvent('paste', { ...init, clipboardData: transfer })
        : new DragEvent('drop', { ...init, dataTransfer: transfer })
    );
  }, type);
}

export async function waitForPopout(app: ElectronApplication, mainWindow: Page): Promise<Page> {
  let composer: Page;
  let startupError: string;
  await expect
    .poll(
      async () => {
        for (const page of app.windows()) {
          if (page === mainWindow) continue;
          if (await page.locator('.composer-inner-wrap').count()) {
            composer = page;
            return true;
          }
          const text = await page
            .locator('body')
            .innerText({ timeout: 500 })
            .catch(() => '');
          // A pre-warmed window that crashed never becomes a composer.
          if (text.includes('Mailspring failed to start')) startupError = text;
        }
        return !!startupError;
      },
      // A dev build compiles the composer window's sources on a fresh profile.
      { timeout: 30_000 }
    )
    .toBe(true);
  if (startupError) throw new Error(`The pop-out window crashed. ${startupError}`);
  return composer!;
}

/** Edits the profile that `prepareTestConfigDir` wrote, before the app starts. */
export function profile(edit: (core: any) => void, options = {}) {
  const dir = prepareTestConfigDir(options);
  const file = path.join(dir, 'config.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config['*'].core.composing.markdown = true;
  edit(config['*'].core);
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  return dir;
}

/** Replaces the body of every seeded message, before the app starts. */
export function seedMessageBodies(configDir: string, body: string) {
  const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
  try {
    const bodyColumn = (db.pragma('table_info(MessageBody)') as any[])[1].name;
    db.prepare(`UPDATE MessageBody SET ${bodyColumn} = ?`).run(body);
  } finally {
    db.close();
  }
}

/**
 * The synthetic mailbox has no running sync worker. Feeds the queued local saves back into the
 * draft lookup that Send uses, and records each send task. An attachment from `heldFile` stays
 * pending until `app.releaseAttachment()` runs.
 */
export async function captureSends(page: Page, heldFile: string = null) {
  await page.evaluate((heldFile) => {
    const app = window as any;
    const { Actions, AttachmentStore, DatabaseStore, Message } = app.$m;
    app.AppEnv.config.set('core.sending.undoSend', 0);
    // The rows that the database would already hold, for drafts that Send finds unchanged.
    const saved = new Map(
      Object.values(app.$m.DraftStore._draftSessions)
        .filter((session: any) => session.draft())
        .map((session: any) => [session.headerMessageId, session.draft().toJSON()])
    );
    const tasks = [];
    const file = require('path').join(app.AppEnv.getConfigDirPath(), 'e2e-send-tasks.json');
    Actions.queueTask.listen((task) => {
      if (task.constructor.name === 'SyncbackDraftTask') {
        saved.set(task.headerMessageId, task.draft.toJSON());
      }
      if (task.constructor.name === 'SendDraftTask') {
        tasks.push({ saved: saved.get(task.headerMessageId), sent: task.toJSON() });
        // A file, because a pop-out composer closes itself as soon as it has sent.
        require('fs').writeFileSync(file, JSON.stringify(tasks));
      }
    });
    const findBy = DatabaseStore.findBy.bind(DatabaseStore);
    DatabaseStore.findBy = (model, condition) => {
      const row = condition?.draft && saved.get(condition.headerMessageId);
      if (model === Message && row) return { include: async () => new Message({}).fromJSON(row) };
      return findBy(model, condition);
    };
    const addNow = AttachmentStore._addAttachmentNow.bind(AttachmentStore);
    AttachmentStore._addAttachmentNow = async (options) => {
      if (options.filePath === heldFile) {
        await new Promise<void>((resolve) => (app.releaseAttachment = resolve));
      }
      return addNow(options);
    };
  }, heldFile);
}

export function sendTasks(configDir: string): { saved: any; sent: any }[] {
  const file = path.join(configDir, 'e2e-send-tasks.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
}

/** Scrolls the pane around an element back and forth by a pixel, so that it counts as scrolling. */
export async function keepScrolling(target: Locator) {
  await target.evaluate(async (element) => {
    const pane = element.closest('.scroll-region-content');
    setInterval(() => (pane.scrollTop += pane.scrollTop % 2 ? 1 : -1), 50);
    while (!pane.closest('.scroll-region').classList.contains('scrolling'))
      await new Promise((r) => requestAnimationFrame(r));
  });
}
