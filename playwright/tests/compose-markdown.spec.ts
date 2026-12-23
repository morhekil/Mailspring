import { expect, Page, test } from '@playwright/test';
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
import {
  asSent,
  captureSends,
  deliverFile,
  markdownEditor,
  paste,
  profile,
  QUOTE_FRAME,
  quoteFrame,
  seedMessageBodies,
  sendTasks,
  sessionSource,
  setSource,
  waitForPopout,
} from '../markdown-helpers';

const replaceMarkdownBody = (source: string, body: string): string =>
  require('../../app/src/components/composer-editor/markdown-body').replaceMarkdownBody(
    source,
    body
  );

test('a fresh composer switches format and keeps the exact source', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    await mainWindow.locator('.item-compose').click();
    const composer = (await findComposer(electronApp))!;
    await expect(composer.getByRole('button', { name: 'Use Markdown' })).toBeVisible();
    await composer.getByRole('button', { name: 'Use Markdown' }).press('Enter');

    const editor = markdownEditor(composer);
    await expect(editor).toBeFocused();
    await expect(editor).toHaveAttribute('aria-multiline', 'true');
    await composer.getByRole('button', { name: 'Use Rich Text' }).press('Enter');
    await expect(editor).toBeHidden();
    await composer.getByRole('button', { name: 'Use Markdown' }).press('Enter');
    await expect(editor).toBeFocused();

    await composer.keyboard.type('first **line**');
    await composer.keyboard.press('Enter');
    await composer.keyboard.type('second café');
    expect(await sessionSource(composer)).toBe('first **line**\nsecond café');
    await expect(composer.getByRole('button', { name: 'Use Rich Text' })).toBeHidden();

    const text = 'first **line**  \nsecond\tcafé\n\n\n\n    code\n';
    await setSource(composer, text);
    expect(await sessionSource(composer)).toBe(text);
    await expect(editor.locator('strong')).toContainText('line');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('switching an untouched Markdown reply to rich text collapses the original', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp(profile(() => {}));
  try {
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    await expect(markdownEditor(mainWindow)).toBeVisible();
    await mainWindow.getByRole('button', { name: 'Use Rich Text' }).click();

    const body = mainWindow.locator('.composer-body-wrap');
    const quote = body.locator('blockquote');
    await expect(quote).toContainText('synthetic message');
    await expect(quote).toBeHidden();
    await body.locator('.quoted-text-control .dots').click();
    await expect(quote).toBeVisible();
  } finally {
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
    await expect(markdownEditor(newMail)).toBeVisible();
    expect(await sessionSource(newMail)).toBe('');
    await closeComposerWindows(electronApp);

    await mainWindow.locator('.item-compose').click({ modifiers: ['Alt'] });
    const plain = (await findComposer(electronApp))!;
    await expect(plain.locator('.composer-editor-plaintext textarea')).toHaveValue('');
    await closeComposerWindows(electronApp);

    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeVisible();
    await mainWindow.locator('.composer-participant-field.to-field').click();
    await mainWindow.keyboard.press('Tab');
    await expect(editor).toBeFocused();
    await mainWindow.keyboard.type('The **reply**.');
    const quote = quoteFrame(mainWindow).locator('blockquote.gmail_quote');
    await expect(quote).toHaveCount(1);
    await expect(quote).toContainText('synthetic message');

    // Typing patches around the quote frame: the quote is not parsed again.
    await quote.evaluate((element) => {
      (element as any).keptAcrossTyping = true;
      (element.ownerDocument as any).keptAcrossTyping = true;
    });
    await mainWindow.keyboard.type(' More *text*.');
    await expect(editor.locator('em')).toContainText('text');
    expect(
      await quote.evaluate(
        (element: any) => element.keptAcrossTyping && element.ownerDocument.keptAcrossTyping
      )
    ).toBe(true);
    const typed = 'The **reply**. More *text*.';
    expect(await sessionSource(mainWindow)).toBe(typed);

    await mainWindow.evaluate(() =>
      (window as any).AppEnv.config.set('core.composing.markdown', false)
    );
    await mainWindow.locator('.show-popout').click();
    const popped = await waitForPopout(electronApp, mainWindow);
    await expect(markdownEditor(popped)).toBeVisible();
    expect(await sessionSource(popped)).toBe(typed);
    await expect(quoteFrame(popped).locator('.gmail_quote')).toHaveCount(1);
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
    const text = '**From change**\n\n    café\n';
    await setSource(composer, text);
    const frame = quoteFrame(composer);
    await expect(frame.locator('signature i')).toHaveText('Signature one');

    await expect(composer.locator('.signature-button-dropdown .only-item')).toBeVisible();
    await from.locator('.only-item').click();
    await from
      .locator('.contact')
      .getByText(/account2@example\.test/)
      .click();
    await expect(from.locator('.only-item')).toContainText('account2@example.test');
    await expect(frame.locator('signature')).toHaveCount(1);
    await expect(frame.locator('signature b')).toHaveText('Signature two');
    await expect(markdownEditor(composer).locator('strong')).toContainText('From change');
    expect(await sessionSource(composer)).toBe(text);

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
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeVisible();
    const text = 'I am **forwarding**. [Reference](https://example.test/gmail_quote)  \n';
    await setSource(mainWindow, text);
    const frame = quoteFrame(mainWindow);
    await expect(frame.locator('signature b')).toHaveText('First name');
    await expect(frame.locator('div.gmail_quote p').first()).toContainText('synthetic message');

    await mainWindow.locator('.signature-button-dropdown .only-item').click();
    await mainWindow.getByText('Second signature', { exact: true }).click();
    await expect(frame.locator('signature')).toHaveCount(1);
    await expect(frame.locator('signature a')).toHaveText('Second name');
    expect(await sessionSource(mainWindow)).toBe(text);

    await mainWindow.locator('.show-popout').click();
    const popped = await waitForPopout(electronApp, mainWindow);
    await expect(markdownEditor(popped)).toBeVisible();
    expect(await sessionSource(popped)).toBe(text);
    await expect(quoteFrame(popped).locator('signature')).toContainText('Second name');
    await expect(quoteFrame(popped).locator('.gmail_quote')).toContainText('Forwarded Message');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

test('Send commits the final keystroke once, with pasted and dropped attachments', async () => {
  const { electronApp, mainWindow, configDir } = await launchApp();
  try {
    const droppedFile = path.join(configDir, 'drop-note.txt');
    fs.writeFileSync(droppedFile, 'Dropped attachment fixture');
    await mainWindow.evaluate(() =>
      (window as any).AppEnv.config.set('core.composing.markdown', true)
    );
    await captureSends(mainWindow, droppedFile);

    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeVisible();
    await setSource(mainWindow, 'The **final** ');
    // A clipboard blob without a path, as for a screenshot.
    await editor.evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(
        new File(['Pasted attachment fixture'], 'paste-note.txt', { type: 'text/plain' })
      );
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
      );
    });
    await expect(mainWindow.locator('.attachments-area')).toContainText('Pasted File');
    expect(await sessionSource(mainWindow)).toBe('The **final** ');

    await editor.evaluate((element, filePath) => {
      const transfer = new DataTransfer();
      transfer.setData('text/mailspring-file-url', `file://${filePath}`);
      transfer.setData('text/plain', 'drop-note.txt');
      element.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true })
      );
    }, droppedFile);
    await mainWindow.waitForFunction(() => Boolean((window as any).releaseAttachment));

    await editor.press('Meta+ArrowDown');
    await editor.press('x');
    // Back to the end of the bold word, which shows its Markdown.
    await editor.press('ArrowLeft');
    await editor.press('ArrowLeft');
    await expect(editor.getByText('**').first()).toBeVisible();
    await editor.press('Meta+Enter');

    // While Send waits for the attachment, nothing changes and no Markdown shows.
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await mainWindow.keyboard.type('late');
    await paste(editor, { 'text/plain': 'late' });
    expect(await sessionSource(mainWindow)).toBe('The **final** x');
    await expect(editor.getByText('**').first()).toBeHidden();
    expect(sendTasks(configDir)).toEqual([]);
    await mainWindow.evaluate(() => (window as any).releaseAttachment());

    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    const [{ saved, sent }] = sendTasks(configDir);
    if (!saved) throw new Error('Send did not capture the saved draft');
    const signatureStart = saved.body.indexOf('<signature ');
    expect(signatureStart).toBeGreaterThan(0);
    const expectedBody = replaceMarkdownBody(
      'The **final** x',
      '<br>' + saved.body.slice(signatureStart)
    );
    expect(sent.draft.body).toBe(await asSent(mainWindow, expectedBody));
    expect(sent.draft.body.match(/<strong>final<\/strong> x/g)).toHaveLength(1);
    expect(sent.draft.body).toContain('synthetic message');
    expect(sent.draft.files.map((file) => file.filename)).toEqual(['Pasted File', 'drop-note.txt']);
    expect(JSON.stringify(sent)).not.toContain('**final**');
    expect(sent.draft).not.toHaveProperty('markdownSource');
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});

// Words that each occur once, so that both renderings can be measured word by word.
const paritySource = [
  'Alpha paragraph',
  '',
  'Bravo one',
  'Charlie two',
  '',
  '',
  '',
  '',
  '',
  'Delta after',
  '',
  '# Echo',
  'Foxtrot below',
  '',
  '## Golf',
  '### Hotel',
  '#### India',
  '##### Juliett',
  '###### Kilo',
  '',
  '- Lima',
  '  - Mike',
  '- Nectar',
  '',
  '1. Oscar',
  '1. Papa',
  '',
  '> Quebec',
  '> > Romeo',
  '',
  '```',
  'Sierra',
  '```',
  '',
  '    Tango',
  '',
  '| Uniform | Victor |',
  '| :- | -: |',
  '| Whiskey | Xray |',
  '',
  'Yankee **Zulu** *Amber* ~~Basil~~ `Cedar` [Dahlia](https://example.test) \\*Elm\\*',
  '',
  'Fennel',
  '===',
  '',
  '---',
  '',
  'Ginger <br> tail',
].join('\n');

const words = paritySource.match(/\b[A-Z][a-z]+\b/g)!;

/** Where each word is drawn, relative to the first, and how it looks. */
function measure(element: Element, words: string[]) {
  const origin = element.getBoundingClientRect();
  const found: Record<string, any> = {};
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let first: DOMRect | undefined;
  for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
    for (const match of node.data.matchAll(/\b[A-Z][a-z]+\b/g)) {
      const range = element.ownerDocument.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const rect = range.getBoundingClientRect();
      if (!words.includes(match[0]) || !rect.width) continue;
      first = first || rect;
      const parent = node.parentElement;
      if (!parent) throw new Error('The measured text has no parent element');
      const style = getComputedStyle(parent);
      const decorations = [];
      for (let box: HTMLElement | null = parent; box && box !== element; box = box.parentElement) {
        const line = getComputedStyle(box).textDecorationLine;
        if (line !== 'none') decorations.push(line);
      }
      const quote = parent.closest('blockquote');
      found[match[0]] = {
        left: Math.round(rect.left - origin.left),
        top: Math.round(rect.top - first.top),
        font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.lineHeight}`,
        family: style.fontFamily,
        decoration: decorations.join(' '),
        quoteBorder: quote
          ? `${getComputedStyle(quote).borderLeftWidth} ${getComputedStyle(quote).borderLeftColor}`
          : '',
      };
    }
  }
  return found;
}

test('the editor draws a sent message as the message viewer does', async ({}, testInfo) => {
  const dir = profile(() => {});
  seedMessageBodies(dir, replaceMarkdownBody(paritySource, ''));
  const { electronApp, mainWindow, configDir } = await launchApp(dir);
  try {
    await openThread(mainWindow, 0);
    const viewer = mainWindow.locator('#message-list iframe').first().contentFrame();
    const sentBody = viewer.locator('.mailspring-markdown-body').first();
    await expect(sentBody).toContainText('tail');
    const sent = await sentBody.evaluate(measure, words);
    const sentWords = (await sentBody.innerText()).split(/\s+/).filter(Boolean);
    await sentBody.screenshot({ path: testInfo.outputPath('viewer.png') });

    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeVisible();
    await setSource(mainWindow, paritySource);
    await mainWindow.evaluate(() => (document.activeElement as HTMLElement).blur());
    await editor.screenshot({ path: testInfo.outputPath('editor.png') });
    const drawn = await editor.evaluate(measure, words);

    // Markdown stays hidden: the editor shows the same words as the mail.
    expect((await editor.innerText()).split(/\s+/).filter(Boolean)).toEqual(sentWords);

    expect(Object.keys(sent).sort()).toEqual([...words].sort());
    const differences = [];
    const indent = drawn[words[0]].left - sent[words[0]].left;
    for (const word of words) {
      const [mail, shown] = [sent[word], drawn[word] || {}];
      for (const key of ['font', 'family', 'decoration', 'quoteBorder']) {
        if (shown[key] !== mail[key]) {
          differences.push(`${word} ${key}: viewer ${mail[key]}, editor ${shown[key]}`);
        }
      }
      for (const key of ['left', 'top']) {
        const offset = key === 'left' ? indent : 0;
        if (!(Math.abs(shown[key] - offset - mail[key]) <= 2)) {
          differences.push(`${word} ${key}: viewer ${mail[key]}, editor ${shown[key] - offset}`);
        }
      }
    }
    expect(differences).toEqual([]);
    expect(await editor.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await expect(mainWindow.locator(QUOTE_FRAME)).toBeVisible();
  } finally {
    await closeComposerWindows(electronApp);
    await closeApp(electronApp, configDir);
  }
});
