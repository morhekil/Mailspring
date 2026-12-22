import { ElectronApplication, expect, FrameLocator, Page, test } from '@playwright/test';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  closeApp,
  closeComposerWindows,
  findComposer,
  launchApp,
  openThread,
  prepareTestConfigDir,
} from '../helpers';

async function waitForPopout(app: ElectronApplication, mainWindow: Page) {
  let composer: Page;
  await expect
    .poll(async () => {
      for (const page of app.windows()) {
        if (page !== mainWindow && (await page.locator('.composer-inner-wrap').count())) {
          composer = page;
          return true;
        }
      }
      return false;
    })
    .toBe(true);
  return composer!;
}

test('a fresh composer switches format and keeps exact source through keyboard preview', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.locator('.item-compose').click();
    const composer = (await findComposer(electronApp))!;
    await expect(composer.getByRole('button', { name: 'Use Markdown' })).toBeVisible();
    await composer.getByRole('button', { name: 'Use Markdown' }).press('Enter');

    const source = composer.getByRole('textbox', { name: 'Markdown source' });
    await expect(source).toBeFocused();
    await composer.getByRole('button', { name: 'Use Rich Text' }).press('Enter');
    await expect(source).toBeHidden();
    await composer.getByRole('button', { name: 'Use Markdown' }).press('Enter');

    const text = 'first **line**  \nsecond café\n\n    code\n';
    await source.fill(text);
    await expect(composer.getByRole('button', { name: 'Use Rich Text' })).toBeHidden();

    // The preview renders beside the source without a click.
    const toggle = composer.getByRole('button', { name: 'Preview' });
    const frame = composer.locator('iframe[title="Markdown preview"]');
    const preview = composer.frameLocator('iframe[title="Markdown preview"]');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(preview.locator('strong')).toHaveText('line');
    await expect(preview.locator('pre code')).toHaveText('code\n');
    await expect(source).toBeFocused();

    // Keyboard order is source, toggle, preview; the toggle hides and shows the pane.
    await source.press('Tab');
    await expect(toggle).toBeFocused();
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(frame).toHaveCount(0);
    await expect(source).toBeVisible();
    await toggle.press('Space');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(preview.locator('strong')).toHaveText('line');
    await toggle.press('Tab');
    await expect(frame).not.toBeFocused();
    await expect(toggle).not.toBeFocused();

    // A mouse click on the toggle leaves the cursor in the source.
    await source.focus();
    await source.press('Meta+ArrowUp');
    await toggle.click();
    await expect(frame).toHaveCount(0);
    await expect(source).toBeFocused();
    await composer.keyboard.type('>');
    await toggle.click();
    await expect(preview.locator('blockquote strong')).toHaveText('line');
    await source.press('Backspace');
    await expect(source).toHaveValue(text);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('the Markdown default applies to new mail and replies, with Option for plain text', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.keyboard.press('Meta+,');
    await mainWindow
      .locator('.preferences-sidebar .item')
      .getByText('Mail', { exact: true })
      .click();
    const setting = mainWindow.getByRole('switch', { name: 'Use Markdown for new drafts' });
    await expect(setting).toHaveAttribute('aria-checked', 'false');
    await setting.press('Space');
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    await mainWindow.getByRole('button', { name: 'Mail', exact: true }).click();
    await expect(mainWindow.locator('.preferences-wrap')).toBeHidden();

    await mainWindow.locator('.item-compose').click();
    const newMail = (await findComposer(electronApp))!;
    await expect(newMail.getByRole('textbox', { name: 'Markdown source' })).toHaveValue('');
    await closeComposerWindows(electronApp);

    await mainWindow.locator('.item-compose').click({ modifiers: ['Alt'] });
    const plain = (await findComposer(electronApp))!;
    await expect(plain.locator('.composer-editor-plaintext textarea')).toHaveValue('');
    await closeComposerWindows(electronApp);

    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const source = mainWindow.getByRole('textbox', { name: 'Markdown source' });
    await expect(source).toHaveValue('');
    await mainWindow.locator('.composer-participant-field.to-field').click();
    await mainWindow.keyboard.press('Tab');
    expect(await source.evaluate((el) => document.activeElement === el)).toBe(true);
    const text = 'The **reply**.  \n\n';
    await source.fill(text);
    const preview = mainWindow.frameLocator('iframe[title="Markdown preview"]');
    await expect(preview.locator('strong')).toHaveText('reply');
    await expect(preview.locator('blockquote.gmail_quote')).toHaveCount(1);
    await expect(preview.locator('blockquote.gmail_quote')).toContainText('synthetic message');

    // Typing patches the preview document in place: the quote is not parsed again.
    await preview.locator('blockquote.gmail_quote').evaluate((quote) => {
      (quote as any).keptAcrossTyping = true;
      (quote.ownerDocument as any).keptAcrossTyping = true;
    });
    await source.pressSequentially('More *text*.');
    await expect(preview.locator('em')).toHaveText('text');
    expect(
      await preview
        .locator('blockquote.gmail_quote')
        .evaluate((quote: any) => quote.keptAcrossTyping && quote.ownerDocument.keptAcrossTyping)
    ).toBe(true);
    const typed = await source.inputValue();

    // Hiding the preview is remembered for the next composer.
    await mainWindow.getByRole('button', { name: 'Preview' }).press('Enter');
    await expect(mainWindow.locator('iframe[title="Markdown preview"]')).toHaveCount(0);

    await mainWindow.evaluate(() =>
      (window as any).AppEnv.config.set('core.composing.markdown', false)
    );
    await mainWindow.locator('.show-popout').click();
    const popped = await waitForPopout(electronApp, mainWindow);
    await expect(popped.getByRole('textbox', { name: 'Markdown source' })).toHaveValue(typed);
    const poppedToggle = popped.getByRole('button', { name: 'Preview' });
    await expect(poppedToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(popped.locator('iframe[title="Markdown preview"]')).toHaveCount(0);
    await poppedToggle.press('Enter');
    await expect(
      popped.frameLocator('iframe[title="Markdown preview"]').locator('.gmail_quote')
    ).toHaveCount(1);
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('changing From keeps the source and applies the new account signature', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp(
    prepareTestConfigDir({ accountCount: 2 })
  );
  try {
    await mainWindow.evaluate(() => {
      const app = window as any;
      const config = app.AppEnv.config;
      config.set('core.composing.markdown', true);
      config.set(
        'core.sending.defaultAccountIdForSend',
        app.$m.AccountStore.accountForEmail('account1@example.test').id
      );
      config.set('signatures', {
        one: { id: 'one', title: 'Account one', body: '<div><i>Signature one</i></div>' },
        two: { id: 'two', title: 'Account two', body: '<div><b>Signature two</b></div>' },
      });
      config.set('defaultSignatures', {
        'account1@example.test': 'one',
        'account2@example.test': 'two',
      });
    });
    await mainWindow.waitForFunction(() => {
      const { SignatureStore, ComponentRegistry } = (window as any).$m;
      return (
        SignatureStore.signatureForEmail('account1@example.test')?.id === 'one' &&
        SignatureStore.signatureForEmail('account2@example.test')?.id === 'two' &&
        ComponentRegistry.findComponentsMatching({ role: 'Composer:FromFieldComponents' }).length >
          0
      );
    });
    await mainWindow.locator('.item-compose').click();
    const composer = await waitForPopout(electronApp, mainWindow);
    const from = composer.locator('.from-field > .button-dropdown');
    await expect(from.locator('.only-item')).toContainText('account1@example.test');
    const source = composer.getByRole('textbox', { name: 'Markdown source' });
    const text = '**From change**\n\n    café\n';
    await source.fill(text);
    const preview = composer.frameLocator('iframe[title="Markdown preview"]');
    await expect(preview.locator('signature i')).toHaveText('Signature one');

    await expect(composer.locator('.signature-button-dropdown .only-item')).toBeVisible();
    await from.locator('.only-item').click();
    await from
      .locator('.contact')
      .getByText(/account2@example\.test/)
      .click();
    await expect(from.locator('.only-item')).toContainText('account2@example.test');
    await expect(source).toHaveValue(text);
    await expect(preview.locator('signature')).toHaveCount(1);
    await expect(preview.locator('signature b')).toHaveText('Signature two');
    await expect(preview.locator('strong')).toHaveText('From change');

    const draft = await composer.evaluate(async () => {
      const app = window as any;
      const { headerMessageId } = app.AppEnv.getWindowProps();
      const session = await app.$m.DraftStore.sessionForClientId(headerMessageId);
      await session.changes.commit();
      return session.draft().toJSON();
    });
    expect(draft.from[0].email).toBe('account2@example.test');
    expect(draft.body).toContain('<signature id="two">');
    expect(draft.body).not.toContain('Signature one');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('a forwarded message keeps its formatted quote and replacement signature across pop-out', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.evaluate(() => {
      const config = (window as any).AppEnv.config;
      config.set('core.composing.markdown', true);
      config.set('signatures', {
        first: { id: 'first', title: 'First signature', body: '<div><b>First name</b></div>' },
        second: {
          id: 'second',
          title: 'Second signature',
          body: '<div><a href="https://example.test/about">Second name</a></div>',
        },
      });
      config.set('defaultSignatures', { 'account1@example.test': 'first' });
    });
    await mainWindow.waitForFunction(() => {
      const { SignatureStore, ComponentRegistry } = (window as any).$m;
      return (
        SignatureStore.signatureForEmail('account1@example.test')?.id === 'first' &&
        SignatureStore.getSignatures().second?.id === 'second' &&
        ComponentRegistry.findComponentsMatching({ role: 'Composer:FromFieldComponents' }).length >
          0
      );
    });
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('f');
    const source = mainWindow.getByRole('textbox', { name: 'Markdown source' });
    await expect(source).toHaveValue('');
    const text = 'I am **forwarding**. [Reference](https://example.test/gmail_quote)  \n';
    await source.fill(text);
    const toggle = mainWindow.getByRole('button', { name: 'Preview' });
    const preview = mainWindow.frameLocator('iframe[title="Markdown preview"]');
    await expect(preview.locator('signature b')).toHaveText('First name');
    await expect(preview.locator('div.gmail_quote p').first()).toContainText('synthetic message');

    await mainWindow.locator('.signature-button-dropdown .only-item').click();
    await mainWindow.getByText('Second signature', { exact: true }).click();
    await expect(source).toHaveValue(text);
    await expect(preview.locator('signature')).toHaveCount(1);
    await expect(preview.locator('signature a')).toHaveText('Second name');
    await expect(preview.getByRole('link', { name: 'Reference' })).toBeVisible();

    // Links in the preview do not open: a click leaves the document in place.
    await preview.locator('#authored').evaluate((authored) => {
      (authored.ownerDocument as any).keptAcrossClick = true;
    });
    await preview.getByRole('link', { name: 'Reference' }).click();
    await mainWindow.waitForTimeout(500);
    await expect(preview.getByRole('link', { name: 'Reference' })).toBeVisible();
    expect(
      await preview.locator('#authored').evaluate((el: any) => el.ownerDocument.keptAcrossClick)
    ).toBe(true);

    // Tab passes from the source to the toggle and then beyond the preview and its links.
    await source.focus();
    await source.press('Tab');
    await expect(toggle).toBeFocused();
    await toggle.press('Tab');
    expect(
      await mainWindow.evaluate(() => {
        const active = document.activeElement;
        return active.tagName !== 'IFRAME' && !active.closest('.composer-editor-markdown');
      })
    ).toBe(true);
    await expect(preview.locator('div.gmail_quote')).toHaveCount(1);

    await mainWindow.locator('.show-popout').click();
    const popped = await waitForPopout(electronApp, mainWindow);
    await expect(popped.getByRole('textbox', { name: 'Markdown source' })).toHaveValue(text);
    const poppedPreview = popped.frameLocator('iframe[title="Markdown preview"]');
    await expect(poppedPreview.locator('signature')).toContainText('Second name');
    await expect(poppedPreview.locator('.gmail_quote')).toContainText('Forwarded Message');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('Send commits the final Markdown keystroke with pasted and dropped attachments', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    const droppedFile = path.join(configDir, 'drop-note.txt');
    fs.writeFileSync(droppedFile, 'Dropped attachment fixture');
    await mainWindow.evaluate((filePath) => {
      const app = window as any;
      const { Actions, AttachmentStore, DatabaseStore, Message } = app.$m;
      app.AppEnv.config.set('core.composing.markdown', true);
      app.AppEnv.config.set('core.sending.undoSend', 0);

      // The synthetic mailbox has no running sync worker. Feed the queued local
      // saves back into just the draft lookup used by Send, then capture its task.
      const saved = new Map();
      app.markdownSendTasks = [];
      Actions.queueTask.listen((task) => {
        if (task.constructor.name === 'SyncbackDraftTask') {
          saved.set(task.headerMessageId, task.draft.toJSON());
        }
        if (task.constructor.name === 'SendDraftTask') {
          app.markdownSendTasks.push({
            saved: saved.get(task.headerMessageId),
            sent: task.toJSON(),
          });
        }
      });
      const findBy = DatabaseStore.findBy.bind(DatabaseStore);
      DatabaseStore.findBy = (model, condition) => {
        const row = condition?.draft && saved.get(condition.headerMessageId);
        if (model === Message && row) {
          return { include: async () => new Message({}).fromJSON(row) };
        }
        return findBy(model, condition);
      };

      const addNow = AttachmentStore._addAttachmentNow.bind(AttachmentStore);
      AttachmentStore._addAttachmentNow = async (options) => {
        if (options.filePath === filePath) {
          await new Promise<void>((resolve) => {
            app.finishDroppedAttachment = resolve;
          });
        }
        return addNow(options);
      };
    }, droppedFile);

    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const source = mainWindow.getByRole('textbox', { name: 'Markdown source' });
    await source.fill('The **final** ');
    await source.evaluate((textarea) => {
      const data = new DataTransfer();
      data.items.add(
        new File(['Pasted attachment fixture'], 'paste-note.txt', { type: 'text/plain' })
      );
      textarea.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
    });
    await expect(mainWindow.locator('.attachments-area')).toContainText('Pasted File');
    await expect(source).toHaveValue('The **final** ');

    await source.evaluate((textarea, filePath) => {
      const transfer = new DataTransfer();
      transfer.setData('text/mailspring-file-url', `file://${filePath}`);
      textarea.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true }));
    }, droppedFile);
    await mainWindow.waitForFunction(() => Boolean((window as any).finishDroppedAttachment));

    await source.press('End');
    await source.press('x');
    await source.press('Meta+Enter');
    await expect(source).toHaveJSProperty('readOnly', true);
    expect(await mainWindow.evaluate(() => (window as any).markdownSendTasks)).toEqual([]);
    await mainWindow.evaluate(() => (window as any).finishDroppedAttachment());

    const sentTasks = () => mainWindow.evaluate(() => (window as any).markdownSendTasks);
    await expect.poll(sentTasks).toHaveLength(1);
    const [{ saved, sent }] = await sentTasks();
    expect(saved.body).toContain('<p style="margin:1em 0">The <strong>final</strong> x</p>');
    expect(
      sent.draft.body.match(/<p style="margin:1em 0">The <strong>final<\/strong> x<\/p>/g)
    ).toHaveLength(1);
    expect(sent.draft.body).toContain('synthetic message');
    expect(sent.draft.files.map((file) => file.filename)).toEqual(['Pasted File', 'drop-note.txt']);
    expect(JSON.stringify(sent)).not.toContain('**final**');
    expect(sent.draft).not.toHaveProperty('markdownSource');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('a sent Markdown message keeps the spacing of its preview in the message viewer', async () => {
  const { replaceMarkdownBody } = require('../../app/src/components/composer-editor/markdown-body');
  const source =
    'First paragraph\n\nSecond paragraph\n\n# One\n\n## Two\n\n### Three\n\n- item\n  - nested\n\n' +
    '1. ordered\n\n> quoted\n>\n> again\n\n```\nfenced\n```\n\n    indented\n\n' +
    '| a | b |\n| - | - |\n| c | d |\n\nLast paragraph';
  const dir = prepareTestConfigDir();
  const db = new Database(path.join(dir, 'edgehill.db'), { fileMustExist: true });
  const bodyColumn = (db.pragma('table_info(MessageBody)') as any[])[1].name;
  db.prepare(`UPDATE MessageBody SET ${bodyColumn} = ?`).run(replaceMarkdownBody(source, ''));
  db.close();

  // In ems, because the viewer and the preview have different base font sizes.
  const spacing = (frame: FrameLocator, scope: string) =>
    frame
      .locator(`${scope} .mailspring-markdown-body`)
      .first()
      .evaluate((body) =>
        Array.from(body.querySelectorAll('p, h1, h2, h3, ul, ol, blockquote, pre, table')).map(
          (el) => {
            const style = getComputedStyle(el);
            const em = (value: string) =>
              (parseFloat(value) / parseFloat(style.fontSize)).toFixed(2);
            return [
              el.tagName,
              em(style.marginTop),
              em(style.marginBottom),
              em(style.marginLeft),
              style.borderLeftWidth,
              style.whiteSpace,
            ].join(' ');
          }
        )
      );

  const { electronApp, mainWindow, configDir } = await launchApp(dir);
  try {
    await mainWindow.evaluate(() => AppEnv.config.set('core.composing.markdown', true));
    await openThread(mainWindow, 0);
    const viewer = mainWindow.locator('#message-list iframe').first().contentFrame();
    const paragraphs = viewer.locator('.mailspring-markdown-body > p');
    await expect(paragraphs).toHaveCount(3);
    const gap = await paragraphs.nth(1).evaluate((second) => {
      const first = second.previousElementSibling;
      return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThan(10);
    const sent = await spacing(viewer, '#inbox-html-wrapper');

    await mainWindow.keyboard.press('r');
    await mainWindow.getByRole('textbox', { name: 'Markdown source' }).fill(source);
    const preview = mainWindow.frameLocator('iframe[title="Markdown preview"]');
    await expect(preview.locator('#authored table')).toHaveCount(1);
    expect(sent).toEqual(await spacing(preview, '#authored'));
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
