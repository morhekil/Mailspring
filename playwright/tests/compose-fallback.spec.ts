import { expect, test } from '@playwright/test';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { closeApp, closeComposerWindows, findComposer, launchApp } from '../helpers';
import type { DraftLookup, QueuedTask, SerializedDraft } from '../renderer-types';

test('focus and a subject-only edit preserve the current HTML of a fallback draft', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    const headerMessageId = 'fallback-draft@example.test';
    const html =
      '<p>Current <b>body</b></p><pre><code>  code\n</code></pre>' +
      '<blockquote class="gmail_quote"><p>Original quote</p></blockquote>';
    const digest = (value: string) => createHash('sha256').update(value).digest('hex');
    const directory = path.join(configDir, 'markdown-drafts');
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(
      path.join(directory, `${digest(headerMessageId)}.json`),
      JSON.stringify({
        mode: 'markdown',
        source: '**Superseded source**',
        html: digest('<p>Old revision</p>'),
      })
    );
    await mainWindow.evaluate(
      ({ headerMessageId, html }) => {
        const app = window as any;
        const { AccountStore, Actions, DraftStore, Message, Contact } = app.$m;
        const account = AccountStore.accounts()[0];
        const draft = new Message({
          id: 'fallback-draft',
          headerMessageId,
          accountId: account.id,
          draft: true,
          from: [account.defaultMe()],
          to: [new Contact({ email: 'recipient@example.test' })],
          subject: 'Fallback fixture',
          date: new Date(),
          body: html,
          files: [],
        });
        DraftStore._createSession(headerMessageId, draft);
        Actions.composePopoutDraft(headerMessageId);
      },
      { headerMessageId, html }
    );
    const composer = (await findComposer(electronApp))!;
    await expect(composer.locator('.composer-editor-markdown')).toHaveCount(0);
    const editor = composer.locator('.RichEditor-root [contenteditable="true"]');
    await editor.focus();
    await editor.press('ArrowRight');

    const draftBody = () =>
      composer.evaluate(async (id) => {
        const session = await (window as any).$m.DraftStore.sessionForClientId(id);
        return session.draft().body;
      }, headerMessageId);
    expect(await draftBody()).toBe(html);

    await composer.evaluate((id) => {
      const app = window as any;
      const { Actions, DatabaseStore, Message } = app.$m;
      app.AppEnv.config.set('core.sending.undoSend', 0);
      const file = require('path').join(app.AppEnv.getConfigDirPath(), 'fallback-send-task.json');
      let saved: SerializedDraft | undefined;
      // The Playwright mailbox cannot run local SyncbackDraftTasks. Replay their
      // serialization at the final lookup, keeping normal Send and its transforms.
      Actions.queueTask.listen((task: QueuedTask & {
        headerMessageId?: string;
        draft?: { toJSON(): SerializedDraft };
      }) => {
        if (task.headerMessageId !== id) return;
        if (task.constructor.name === 'SyncbackDraftTask') {
          if (!task.draft) throw new Error('Syncback task has no draft');
          saved = task.draft.toJSON();
        }
        if (task.constructor.name === 'SendDraftTask') {
          require('fs').writeFileSync(file, JSON.stringify({ saved, sent: task.toJSON() }));
        }
      });
      const findBy = DatabaseStore.findBy.bind(DatabaseStore);
      DatabaseStore.findBy = (model: unknown, filter?: DraftLookup) => {
        if (model === Message && filter?.draft && filter.headerMessageId === id && saved) {
          return { include: async () => new Message({}).fromJSON(saved) };
        }
        return findBy(model, filter);
      };
    }, headerMessageId);
    const subject = composer.locator('.composer-subject input');
    await subject.fill('Updated subject');
    expect(await draftBody()).toBe(html);
    await subject.press('Meta+Enter').catch((error) => {
      if (!composer.isClosed()) throw error;
    });

    const capture = path.join(configDir, 'fallback-send-task.json');
    await expect.poll(() => fs.existsSync(capture)).toBe(true);
    const { saved, sent } = JSON.parse(fs.readFileSync(capture, 'utf8'));
    expect(saved.body).toBe(html);
    expect(sent.draft.body).toBe(html);
    expect(sent.draft.subject).toBe('Updated subject');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
