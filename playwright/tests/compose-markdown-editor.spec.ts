import { expect, Locator, test } from '@playwright/test';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  closeApp,
  closeComposerWindows,
  findComposer,
  installTaskCapture,
  getCapturedTasks,
  launchApp,
  openThread,
} from '../helpers';
import {
  asSent,
  captureSends,
  deliverFile,
  draftFiles,
  keepScrolling,
  markdownEditor,
  paste,
  profile,
  QUOTE_FRAME,
  quoteFrame,
  seedMessageBodies,
  sendTasks,
  sessionBody,
  sessionSource,
  setSource,
  waitForPopout,
} from '../markdown-helpers';

const replaceMarkdownBody = (source: string, body: string): string =>
  require('../../app/src/components/composer-editor/markdown-body').replaceMarkdownBody(
    source,
    body
  );

/** An app with an inline reply open in the Markdown editor. */
async function launchReply(configDir = profile(() => {})) {
  const app = await launchApp(configDir);
  await openThread(app.mainWindow, 0);
  await app.mainWindow.keyboard.press('r');
  const editor = markdownEditor(app.mainWindow);
  await expect(editor).toBeFocused();
  return { ...app, editor };
}

async function quit({ electronApp, configDir }: Awaited<ReturnType<typeof launchApp>>) {
  await closeComposerWindows(electronApp);
  await closeApp(electronApp, configDir);
}

test('undo and redo stay in the editor and leave the mailbox alone', async () => {
  const app = await launchApp(profile(() => {}));
  const { mainWindow } = app;
  try {
    await installTaskCapture(app.electronApp);
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('s');
    const stars = async () =>
      (await getCapturedTasks(mainWindow))
        .filter((task) => task.__cls === 'ChangeStarredTask')
        .map((task) => task.starred);
    await expect.poll(stars).toEqual([true]);

    await mainWindow.keyboard.press('r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeFocused();
    await mainWindow.keyboard.type('one');
    await mainWindow.waitForTimeout(1_200);
    await mainWindow.keyboard.type(' two');

    await mainWindow.keyboard.press('Meta+z');
    expect(await sessionSource(mainWindow)).toBe('one');
    await mainWindow.keyboard.press('Meta+Shift+z');
    expect(await sessionSource(mainWindow)).toBe('one two');
    // Undo with nothing left to undo must not reach the app's undo of the star.
    for (let i = 0; i < 4; i++) await mainWindow.keyboard.press('Meta+z');
    expect(await sessionSource(mainWindow)).toBe('');
    expect(await stars()).toEqual([true]);
  } finally {
    await quit(app);
  }
});

test('Undo and Redo from the Edit menu work in the editor', async () => {
  const app = await launchReply();
  const { mainWindow } = app;
  try {
    await mainWindow.keyboard.type('typed');
    // The command that the menu items and the context menu send to the window.
    await mainWindow.evaluate(() => (window as any).AppEnv.commands.dispatch('core:undo'));
    await expect.poll(() => sessionSource(mainWindow)).toBe('');
    await mainWindow.evaluate(() => (window as any).AppEnv.commands.dispatch('core:redo'));
    await expect.poll(() => sessionSource(mainWindow)).toBe('typed');
  } finally {
    await quit(app);
  }
});

test('the Apple Mail send key sends the last character typed, with its generated parts', async () => {
  const dir = profile((core) => (core.keymapTemplate = 'Apple Mail'));
  const app = await launchApp(dir);
  const { mainWindow, configDir } = app;
  try {
    await captureSends(mainWindow);
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('Meta+r');
    await expect(markdownEditor(mainWindow)).toBeFocused();
    const source = 'one\ntwo\n\n- **three**';
    await setSource(mainWindow, source);
    await mainWindow.keyboard.press('Meta+ArrowDown');
    await mainWindow.keyboard.type('!');
    await mainWindow.keyboard.press('Meta+Shift+D');

    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    const [{ saved, sent }] = sendTasks(configDir);
    if (!saved) throw new Error('Send did not capture the saved draft');
    const signatureStart = saved.body.indexOf('<signature ');
    expect(signatureStart).toBeGreaterThan(0);
    const expectedBody = replaceMarkdownBody(
      `${source}!`,
      '<br>' + saved.body.slice(signatureStart)
    );
    expect(sent.draft.body).toBe(await asSent(mainWindow, expectedBody));
    expect(sent.draft.body).toContain('one<br>');
    expect(sent.draft.body).toContain('gmail_quote');
  } finally {
    await quit(app);
  }
});

test('a pasted ordered list resumes below unindented text in the editor and outgoing HTML', async () => {
  const dir = profile((core) => (core.keymapTemplate = 'Apple Mail'));
  const app = await launchApp(dir);
  const { mainWindow, configDir } = app;
  try {
    await captureSends(mainWindow);
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('Meta+r');
    const editor = markdownEditor(mainWindow);
    await expect(editor).toBeFocused();
    const source = '1. First item that wraps\nonto this line.\n2. Second item.';
    await paste(editor, { 'text/plain': source });
    await expect.poll(() => sessionSource(mainWindow)).toBe(source);
    await expect(editor.locator('ol > li')).toHaveText([
      '1. First item that wraps',
      '2. Second item.',
    ]);
    await mainWindow.keyboard.press('Meta+Shift+D');

    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    const [{ sent }] = sendTasks(configDir);
    await test.info().attach('outgoing.html', { body: sent.draft.body, contentType: 'text/html' });
    expect(sent.draft.body).toContain(
      '<ol style="margin:0">\n<li>First item that wraps</li>\n</ol>\n' +
        '<p style="margin:0">onto this line.</p>\n' +
        '<ol start="2" style="margin:0">\n<li>Second item.</li>\n</ol>'
    );
  } finally {
    await quit(app);
  }
});

test('Tab leaves the editor in both directions without changing the source', async () => {
  const app = await launchReply();
  const { mainWindow, editor } = app;
  try {
    await mainWindow.keyboard.type('- item');
    await mainWindow.keyboard.press('Tab');
    await expect(editor).not.toBeFocused();
    await mainWindow.keyboard.press('Shift+Tab');
    await expect(editor).toBeFocused();
    await mainWindow.keyboard.press('Shift+Tab');
    await expect(editor).not.toBeFocused();
    expect(await sessionSource(mainWindow)).toBe('- item');
  } finally {
    await quit(app);
  }
});

for (const withSignature of [true, false]) {
  test(`an inline reply shows body focus around the composer ${withSignature ? 'with' : 'without'} a signature`, async ({}, testInfo) => {
    const dir = profile(() => {});
    seedMessageBodies(dir, '<p>Original message</p>');
    const app = await launchApp(dir);
    const { mainWindow } = app;
    let bodyOutline: string;
    let forcedColorsOutline: string;
    try {
      await mainWindow.evaluate((withSignature) => {
        const config = (window as any).AppEnv.config;
        config.set(
          'signatures',
          withSignature
            ? { test: { id: 'test', title: 'Test', body: '<div>Test signature</div>' } }
            : {}
        );
        config.set('defaultSignatures', withSignature ? { 'account1@example.test': 'test' } : {});
      }, withSignature);
      await openThread(mainWindow, 0);
      await mainWindow.keyboard.press('r');
      const editor = markdownEditor(mainWindow);
      await expect(editor).toBeFocused();
      await mainWindow.keyboard.type('Reply text');

      const frame = quoteFrame(mainWindow);
      await expect(frame.getByText('Original message')).toBeVisible();
      await expect(frame.locator('signature')).toHaveCount(withSignature ? 1 : 0);
      if (withSignature) {
        await expect(frame.getByText('Test signature')).toBeVisible();
      }

      const composer = mainWindow.locator('#message-list .composer-outer-wrap');
      const body = composer.locator('.composer-editor-markdown');
      await mainWindow.keyboard.press('Tab');
      await expect(editor).not.toBeFocused();
      const blurredBorder = await body.evaluate((el) => getComputedStyle(el).borderTopColor);
      await mainWindow.keyboard.press('Shift+Tab');
      await expect(editor).toBeFocused();
      await composer.screenshot({ path: testInfo.outputPath('keyboard-focused-reply.png') });
      await expect(composer).not.toHaveCSS('box-shadow', 'none');
      await expect(body).not.toHaveCSS('border-top-color', blurredBorder);
      bodyOutline = await editor.evaluate((el) => getComputedStyle(el).outlineStyle);

      await mainWindow.keyboard.type('!');
      await expect(editor).toHaveText('Reply text!');
      await mainWindow.emulateMedia({ forcedColors: 'active' });
      forcedColorsOutline = await body.evaluate((el) => getComputedStyle(el).outlineStyle);
      await mainWindow.emulateMedia({ forcedColors: 'none' });
      await mainWindow.keyboard.press('Shift+Tab');
      await expect(editor).not.toBeFocused();
    } finally {
      await quit(app);
    }
    expect(bodyOutline).toBe('none');
    expect(forcedColorsOutline).toBe('solid');
  });
}

test('a pasted or dropped file is attached once and inserts no text', async () => {
  const dir = profile(() => {});
  const image = path.join(dir, 'pasted.png');
  const note = path.join(dir, 'dropped.txt');
  fs.writeFileSync(image, Buffer.from('iVBORw0KGgo=', 'base64'));
  fs.writeFileSync(note, 'Dropped attachment fixture');
  const app = await launchReply(dir);
  const { mainWindow, editor } = app;
  try {
    await mainWindow.keyboard.type('text');
    await deliverFile(editor, 'paste', image);
    await expect.poll(() => draftFiles(mainWindow)).toEqual(['pasted.png']);
    await deliverFile(editor, 'drop', note);
    await expect.poll(() => draftFiles(mainWindow)).toContain('dropped.txt');
    // A second handler of the same event would attach its copy shortly afterwards.
    await mainWindow.waitForTimeout(1_000);
    expect(await draftFiles(mainWindow)).toEqual(['pasted.png', 'dropped.txt']);
    expect(await sessionSource(mainWindow)).toBe('text');
  } finally {
    await quit(app);
  }
});

test('a new message with no signature has no frame, and a click below the text goes to its end', async () => {
  const app = await launchApp(profile(() => {}));
  try {
    await app.mainWindow.evaluate(() => {
      const config = (window as any).AppEnv.config;
      config.set('signatures', {});
      config.set('defaultSignatures', {});
    });
    await app.mainWindow.locator('.item-compose').click();
    const composer = (await findComposer(app.electronApp))!;
    const editor = markdownEditor(composer);
    await expect(editor).toBeVisible();
    await expect(composer.locator(QUOTE_FRAME)).toHaveCount(0);

    await setSource(composer, 'first\nlast');
    await editor.press('Meta+ArrowUp');
    await composer.locator('.composer-subject input').focus();
    const body = await composer.locator('.compose-body').boundingBox();
    if (!body) throw new Error('The composer body is not visible');
    await composer.mouse.click(body.x + body.width / 2, body.y + body.height - 8);
    await expect(editor).toBeFocused();
    await composer.keyboard.type('!');
    expect(await sessionSource(composer)).toBe('first\nlast!');
  } finally {
    await quit(app);
  }
});

test('a click places the cursor while the draft is scrolling', async () => {
  const app = await launchReply();
  const { mainWindow, editor } = app;
  try {
    await setSource(mainWindow, `first\n\nsecond${'\n\nline'.repeat(60)}`);
    const second = editor.getByText('second');
    await second.scrollIntoViewIfNeeded();
    await keepScrolling(editor);
    // `Locator.click` would wait for the text to stop moving.
    const box = await second.boundingBox();
    if (!box) throw new Error('The second paragraph is not visible');
    const { x, y, width, height } = box;
    await mainWindow.mouse.click(x + Math.min(width, 400) - 2, y + height / 2);
    await mainWindow.keyboard.type('!');
    expect(await sessionSource(mainWindow)).toMatch(/^first\n\nsecond!\n\nline/);
  } finally {
    await quit(app);
  }
});

/** The height the quote frame takes, the height of its content and its height limit. */
const frameSizes = (frame: HTMLIFrameElement) => {
  const doc = frame.contentDocument;
  if (!doc) throw new Error('The quote frame has no document');
  return {
    height: frame.getBoundingClientRect().height,
    content: doc.body.getBoundingClientRect().height,
    limit: 24 * parseFloat(getComputedStyle(frame).fontSize),
  };
};

/** How far the quote frame's document can scroll. */
const frameOverflow = (frame: HTMLIFrameElement) => {
  const scroller = frame.contentDocument?.scrollingElement;
  if (!scroller) throw new Error('The quote frame has no scroll element');
  return scroller.scrollHeight - frame.clientHeight;
};

test('a short quote is shown whole, and its link and script do nothing', async () => {
  const dir = profile(() => {});
  seedMessageBodies(
    dir,
    '<p><a href="https://example.test/quoted">Quoted link</a></p>' +
      '<img src="x" onerror="parent.quoteRan = true"><script>parent.quoteRan = true</script>'
  );
  const app = await launchReply(dir);
  const { mainWindow } = app;
  try {
    const frame = mainWindow.locator(QUOTE_FRAME);
    const link = quoteFrame(mainWindow).getByText('Quoted link');
    await expect(link).toBeVisible();
    await expect
      .poll(async () => {
        const { height, content, limit } = await frame.evaluate(frameSizes);
        return height >= content && height < limit;
      })
      .toBe(true);
    await expect.poll(() => frame.evaluate(frameOverflow)).toBeLessThanOrEqual(0);
    await expect(frame).not.toHaveAttribute('sandbox', /allow-scripts/);

    await mainWindow.evaluate(() => {
      const w = window as any;
      w.opened = [];
      require('electron').shell.openExternal = async (url: string) => w.opened.push(url);
    });
    await link.click();
    await link.click({ modifiers: ['Meta'] });
    await link.click({ button: 'middle' });
    await mainWindow.waitForTimeout(500);
    await expect(link).toBeVisible();
    expect(await mainWindow.evaluate(() => (window as any).opened)).toEqual([]);
    expect(await mainWindow.evaluate(() => (window as any).quoteRan)).toBeUndefined();
  } finally {
    await quit(app);
  }
});

test('a long quote stops at 24em and scrolls', async () => {
  const dir = profile(() => {});
  seedMessageBodies(dir, '<p>Quoted line</p>'.repeat(100));
  const app = await launchReply(dir);
  try {
    const frame = app.mainWindow.locator(QUOTE_FRAME);
    await expect(quoteFrame(app.mainWindow).locator('p')).toHaveCount(100);
    await expect
      .poll(async () => {
        const { height, content, limit } = await frame.evaluate(frameSizes);
        return content > height && height <= limit + 1 && height > limit - 40;
      })
      .toBe(true);
    await frame.evaluate((el: HTMLIFrameElement) => {
      if (!el.contentWindow) throw new Error('The quote frame has no window');
      el.contentWindow.scrollTo(0, 500);
    });
    expect(
      await frame.evaluate((el: HTMLIFrameElement) => {
        if (!el.contentWindow) throw new Error('The quote frame has no window');
        return el.contentWindow.scrollY;
      })
    ).toBeGreaterThan(0);
  } finally {
    await quit(app);
  }
});

/** Clicks the middle of a word as drawn, however the editor divides its text into elements. */
async function clickText(editor: Locator, text: string, button: 'left' | 'middle' = 'left') {
  await editor.scrollIntoViewIfNeeded();
  const point = await editor.evaluate((root, text) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
      const from = node.data.indexOf(text);
      if (from === -1) continue;
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, from + text.length);
      const { left, top, width, height } = range.getBoundingClientRect();
      if (width) return { x: left + width / 2, y: top + height / 2 };
    }
    return null;
  }, text);
  expect(point, `"${text}" is drawn`).not.toBeNull();
  if (!point) throw new Error(`Could not locate "${text}"`);
  await editor.page().mouse.click(point.x, point.y, { button });
}

test('raw HTML stays text and authored links stay inert in the editor', async () => {
  const app = await launchReply();
  const { mainWindow, editor } = app;
  try {
    await mainWindow.evaluate(() => {
      const w = window as any;
      w.opened = [];
      require('electron').shell.openExternal = async (url: string) => w.opened.push(url);
    });
    const hostile =
      '<img src=x onerror="window.injected=1">\n\n<script>window.injected=2</script>\n\n' +
      '<iframe src="https://example.test"></iframe>\n\n' +
      '[bad](javascript:window.injected=3) [good](https://example.test/good) ' +
      '<https://example.test/auto>\n\n| a |\n| - |\n| <img src=x onerror="window.injected=4"> |';
    await setSource(mainWindow, hostile);
    await mainWindow.locator('.composer-participant-field.to-field').click();
    await expect(editor.locator('img, script, iframe')).toHaveCount(0);
    await expect(editor).toContainText('<script>window.injected=2</script>');

    const windows = app.electronApp.windows().length;
    const url = mainWindow.url();
    for (const text of ['good', 'https://example.test/auto']) {
      await clickText(editor, text);
      await mainWindow.keyboard.down('Meta');
      await clickText(editor, text);
      await mainWindow.keyboard.up('Meta');
      await clickText(editor, text, 'middle');
      // Leaving the editor hides the address again, so the next click is on the label.
      await editor.blur();
    }
    await mainWindow.waitForTimeout(500);
    expect(await mainWindow.evaluate(() => (window as any).opened)).toEqual([]);
    expect(await mainWindow.evaluate(() => (window as any).injected)).toBeUndefined();
    expect(mainWindow.url()).toBe(url);
    expect(app.electronApp.windows()).toHaveLength(windows);
    expect(await sessionSource(mainWindow)).toBe(hostile);
  } finally {
    await quit(app);
  }
});

test('a body replaced from outside drops the draft out of Markdown mode', async () => {
  const app = await launchReply();
  const { mainWindow } = app;
  try {
    await mainWindow.keyboard.type('**mine**');
    await mainWindow.evaluate(() => {
      const sessions = (window as any).$m.DraftStore._draftSessions;
      (Object.values(sessions)[0] as any).changes.add({ body: '<div>Translated text</div>' });
    });
    await expect(mainWindow.locator('.composer-editor-markdown')).toHaveCount(0);
    await expect(mainWindow.locator('.RichEditor-root [contenteditable="true"]')).toContainText(
      'Translated text'
    );
    expect(await sessionSource(mainWindow)).toBeNull();
  } finally {
    await quit(app);
  }
});

for (const spellcheck of [true, false]) {
  test(`the editor follows the spelling setting when it is ${spellcheck}`, async () => {
    const app = await launchReply(profile((core) => (core.composing.spellcheck = spellcheck)));
    try {
      await expect(app.editor).toHaveAttribute('spellcheck', String(spellcheck));
      await app.mainWindow.evaluate(
        (value) => (window as any).AppEnv.config.set('core.composing.spellcheck', value),
        !spellcheck
      );
      await expect(app.editor).toHaveAttribute('spellcheck', String(!spellcheck));
    } finally {
      await quit(app);
    }
  });
}

test('with a right-to-left interface each line takes its direction from its text', async ({}, testInfo) => {
  const app = await launchApp(profile((core) => (core.intl = { language: 'ar' })));
  const { mainWindow } = app;
  try {
    await openThread(mainWindow, 0);
    await mainWindow.keyboard.press('r');
    const editor = mainWindow.locator('.composer-editor-markdown [role="textbox"]');
    await expect(editor).toBeFocused();
    await paste(editor, { 'text/plain': 'مرحبا\n\n- عنصر\n\n> اقتباس\n\nLatin line.' });
    await editor.blur();
    await editor.screenshot({ path: testInfo.outputPath('rtl.png') });

    const layout = await editor.evaluate((root) => {
      const box = root.getBoundingClientRect();
      const gaps = (text: string) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
          const from = node.data.indexOf(text);
          if (from === -1) continue;
          const range = document.createRange();
          range.setStart(node, from);
          range.setEnd(node, from + text.length);
          const rect = range.getBoundingClientRect();
          return { left: rect.left - box.left, right: box.right - rect.right };
        }
        throw new Error(`Could not measure "${text}"`);
      };
      const blockquote = root.querySelector('blockquote');
      if (!blockquote) throw new Error('The editor has no blockquote');
      const quote = getComputedStyle(blockquote);
      return {
        paragraph: gaps('مرحبا'),
        item: gaps('عنصر'),
        latin: gaps('Latin line.'),
        quoteBorders: [quote.borderLeftWidth, quote.borderRightWidth],
      };
    });
    expect(layout.paragraph.right).toBeLessThan(layout.paragraph.left);
    expect(layout.item.right).toBeGreaterThan(layout.paragraph.right + 10);
    expect(layout.latin.left).toBeLessThan(layout.latin.right);
    expect(layout.quoteBorders).toEqual(['0px', '2px']);
    // The translated signature wraps, and the short quote must still show without scrolling.
    await expect
      .poll(() => mainWindow.locator(QUOTE_FRAME).evaluate(frameOverflow))
      .toBeLessThanOrEqual(0);
  } finally {
    await quit(app);
  }
});

// A draft saved by the previous renderer, which spaced paragraphs with margins and joined
// single newlines.
const legacySource = 'Legacy **bold** one\ntwo\n\nthree';
const legacyBody =
  '<div class="mailspring-markdown-body"><p style="margin:1em 0">Legacy <strong>bold</strong> ' +
  'one\ntwo</p>\n<p style="margin:1em 0">three</p>\n</div>' +
  '<blockquote class="gmail_quote"><p>Original quote</p></blockquote>';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const legacyId = 'legacy-markdown@example.test';

async function openLegacyDraft() {
  const dir = profile(() => {});
  const sidecar = path.join(dir, 'markdown-drafts', `${digest(legacyId)}.json`);
  const record = JSON.stringify({
    mode: 'markdown',
    source: legacySource,
    html: digest(legacyBody),
  });
  fs.mkdirSync(path.dirname(sidecar), { recursive: true });
  fs.writeFileSync(sidecar, record);

  const app = await launchApp(dir);
  await app.mainWindow.evaluate(
    ({ headerMessageId, body }) => {
      const { AccountStore, Actions, DraftStore, Message, Contact } = (window as any).$m;
      const account = AccountStore.accounts()[0];
      const draft = new Message({
        id: 'legacy-markdown',
        headerMessageId,
        accountId: account.id,
        draft: true,
        from: [account.defaultMe()],
        to: [new Contact({ email: 'recipient@example.test' })],
        subject: 'Legacy fixture',
        date: new Date(),
        body,
        files: [],
      });
      DraftStore._createSession(headerMessageId, draft);
      Actions.composePopoutDraft(headerMessageId);
    },
    { headerMessageId: legacyId, body: legacyBody }
  );
  const composer = await waitForPopout(app.electronApp, app.mainWindow);
  const editor = markdownEditor(composer);
  await expect(editor).toBeVisible();
  return { ...app, composer, editor, sidecar, record };
}

test('an untouched old draft keeps its saved HTML and sidecar, and sends that HTML', async () => {
  const app = await openLegacyDraft();
  const { composer, editor, configDir, sidecar, record } = app;
  try {
    expect(await sessionSource(composer)).toBe(legacySource);
    await editor.focus();
    for (const key of ['Meta+ArrowUp', 'ArrowRight', 'Shift+ArrowDown', 'Meta+a', 'ArrowDown']) {
      await editor.press(key);
    }
    await composer.waitForTimeout(1_000);
    expect(await sessionBody(composer)).toBe(legacyBody);
    expect(fs.readFileSync(sidecar, 'utf8')).toBe(record);

    await captureSends(composer);
    await editor.press('Meta+Enter').catch((error) => {
      if (!composer.isClosed()) throw error;
    });
    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    expect(sendTasks(configDir)[0].sent.draft.body).toBe(legacyBody);
  } finally {
    await quit(app);
  }
});

test('the first edit of an old draft renders it anew, and undo restores what was saved', async () => {
  const app = await openLegacyDraft();
  const { composer, editor, configDir } = app;
  try {
    await editor.focus();
    await editor.press('Meta+ArrowDown');
    await composer.keyboard.type('!');
    expect(await sessionBody(composer)).toBe(replaceMarkdownBody(`${legacySource}!`, legacyBody));
    await composer.keyboard.press('Meta+z');
    expect(await sessionSource(composer)).toBe(legacySource);
    expect(await sessionBody(composer)).toBe(legacyBody);

    await captureSends(composer);
    await editor.press('Meta+Enter').catch((error) => {
      if (!composer.isClosed()) throw error;
    });
    await expect.poll(() => sendTasks(configDir)).toHaveLength(1);
    expect(sendTasks(configDir)[0].sent.draft.body).toBe(legacyBody);
  } finally {
    await quit(app);
  }
});

test('there is one editing pane and no preview setting', async () => {
  // A profile saved while the split preview existed keeps its stored setting.
  const app = await launchReply(profile((core) => (core.composing.markdownPreview = true)));
  const { mainWindow } = app;
  try {
    await expect(mainWindow.locator('.composer-editor-markdown textarea')).toHaveCount(0);
    await expect(mainWindow.getByRole('button', { name: 'Preview' })).toHaveCount(0);
    await expect(mainWindow.locator('iframe[title="Markdown preview"]')).toHaveCount(0);
    const settings = await mainWindow.evaluate(() =>
      Object.keys((window as any).AppEnv.config.getSchema('core.composing').properties)
    );
    expect(settings).toContain('markdown');
    expect(settings).not.toContain('markdownPreview');
  } finally {
    await quit(app);
  }
});
