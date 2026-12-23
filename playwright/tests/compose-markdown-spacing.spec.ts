import { expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  clickSidebarFolder,
  closeApp,
  closeComposerWindows,
  launchApp,
  openThread,
} from '../helpers';
import {
  captureSends,
  deliverFile,
  markdownEditor,
  profile,
  QUOTE_FRAME,
  quoteFrame,
  sendTasks,
  setSource,
} from '../markdown-helpers';

const shortSource = 'Reply';
const longSource = 'Reply\nNext\n\nParagraph\n\n\n- Item\n  - Nested\n\n> Marked\n> > Deeper\n\n\n';

// Feed the intercepted output into a fixture row already in the synthetic Sent folder.
function deliverToSent(
  dir: string,
  draft: { body: string; subject: string; files: { id: string }[] }
) {
  const db = new Database(path.join(dir, 'edgehill.db'), { fileMustExist: true });
  try {
    db.prepare('REPLACE INTO MessageBody VALUES (?, ?, ?)').run(
      'message-000005',
      draft.body,
      1700000000
    );
    db.prepare(
      "UPDATE Message SET subject = ?, data = json_set(data, '$.subject', ?, '$.files', json(?)) WHERE id = ?"
    ).run(
      draft.subject,
      draft.subject,
      JSON.stringify(draft.files.map((file) => ({ ...file, id: `sent-${file.id}` }))),
      'message-000005'
    );
  } finally {
    db.close();
  }
}

async function layout(root: Element, texts: string[]) {
  const frames = Array.from(root.querySelectorAll('iframe'));
  await Promise.all(frames.map((frame) => frame.contentDocument!.fonts.ready));
  const editor = root.querySelector('.md-editor');
  const sources = [
    ...(editor ? [{ element: editor, top: 0, left: 0 }] : []),
    ...frames.map((frame) => {
      const { top, left } = frame.getBoundingClientRect();
      return { element: frame.contentDocument!.body, top, left };
    }),
  ];
  const positions = texts.map((text) => {
    for (const { element, left, top } of sources) {
      const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const start = node.textContent!.indexOf(text);
        if (start < 0) continue;
        const range = element.ownerDocument.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + text.length);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0) {
          return { text, x: rect.x + left, y: rect.y + top, height: rect.height };
        }
      }
    }
    throw new Error(`Could not measure "${text}"`);
  });
  const origin = positions[0];
  return [
    ...positions.map(({ text, x, y, height }) => ({
      text,
      x: x - origin.x,
      y: y - origin.y,
      height,
    })),
    {
      text: 'attachment',
      x: 0,
      y:
        root.querySelector('.download-all, .nylas-attachment-item')!.getBoundingClientRect().top -
        origin.y,
      height: 0,
    },
  ];
}

for (const { action, signature } of [
  { action: 'reply', signature: true },
  { action: 'reply', signature: false },
  { action: 'forward', signature: true },
]) {
  test(`a ${action} ${signature ? 'with' : 'without'} a signature matches its sent spacing`, async ({}, info) => {
    const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
    try {
      await mainWindow.evaluate((signature) => {
        const config = (window as any).AppEnv.config;
        config.set(
          'signatures',
          signature
            ? {
                sample: {
                  id: 'sample',
                  title: 'Sample',
                  body: '<p>Regards</p><p><b>Example Name</b></p>',
                },
              }
            : {}
        );
        config.set('defaultSignatures', signature ? { 'account1@example.test': 'sample' } : {});
      }, signature);
      await captureSends(mainWindow);
      await openThread(mainWindow, 0);
      await mainWindow.keyboard.press(action === 'reply' ? 'r' : 'f');
      const editor = markdownEditor(mainWindow);
      await expect(editor).toBeVisible();
      if (action === 'forward') {
        const recipient = mainWindow.locator('.composer-participant-field.to-field input');
        await recipient.fill('recipient@example.test');
        await recipient.press('Comma');
      }
      await setSource(mainWindow, action === 'reply' && signature ? longSource : shortSource);
      const filenames = action === 'forward' ? ['note.txt', 'second.txt'] : ['note.txt'];
      for (const filename of filenames) {
        const note = path.join(configDir, filename);
        fs.writeFileSync(note, 'Synthetic attachment');
        await deliverFile(editor, 'drop', note);
      }
      await expect(mainWindow.locator('.compose-body .nylas-attachment-item')).toHaveCount(
        filenames.length
      );
      await expect(quoteFrame(mainWindow).locator('.gmail_quote')).toContainText(
        'synthetic message'
      );
      await expect(quoteFrame(mainWindow).locator('signature')).toHaveCount(Number(signature));
      const preview = mainWindow.locator('.composer-body-wrap');
      await editor.blur();
      const width = await preview.locator(QUOTE_FRAME).evaluate((frame) => frame.clientWidth);
      const texts = [
        'Reply',
        ...(action === 'reply' && signature
          ? ['Next', 'Paragraph', 'Item', 'Nested', 'Marked', 'Deeper']
          : []),
        ...(signature ? ['Regards', 'Example Name'] : []),
        ...(action === 'forward' ? ['Forwarded Message'] : []),
        'Test Sender',
        'The synthetic message',
        'The reply can reference',
      ];
      await preview.screenshot({ path: info.outputPath('preview.png') });
      const before = await preview.evaluate(layout, texts);

      await editor.press('Meta+Enter');
      await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
      const [
        {
          sent: { draft },
        },
      ] = sendTasks(configDir);
      deliverToSent(configDir, draft);
      await clickSidebarFolder(mainWindow, 'Sent');
      await mainWindow
        .locator('.thread-list .list-item')
        .filter({ hasText: draft.subject })
        .click();
      const reader = mainWindow.locator('.message-item-area').first();
      const sent = reader.locator('iframe');
      await sent.evaluate((frame, width) => (frame.style.width = `${width}px`), width);
      if (action === 'reply') await reader.locator('.quoted-text-control').click();
      await expect(sent.contentFrame().locator('.gmail_quote')).toContainText('synthetic message');
      await expect(reader.locator('.attachments-area')).toContainText('note.txt');
      await reader.screenshot({ path: info.outputPath('sent.png') });
      const after = await reader.evaluate(layout, texts);
      fs.writeFileSync(info.outputPath('layout.json'), JSON.stringify({ before, after }, null, 2));
      expect(before).toEqual(after);
    } finally {
      await closeComposerWindows(electronApp);
      await closeApp(electronApp, configDir);
    }
  });
}
