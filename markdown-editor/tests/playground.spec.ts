import { expect, test, type Page } from '@playwright/test';

const body = (page: Page) => page.getByRole('textbox', { name: 'Message body' });
const source = (page: Page) => page.evaluate(() => window.playground.editor.getDocument().source);
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function openBlank(page: Page) {
  await page.goto('/#blank');
  await expect(body(page)).toBeFocused();
}

test('opens ready to type, with the exact source and email one click away', async ({ page }) => {
  await openBlank(page);
  await page.keyboard.type('Hello **world**');
  expect(await source(page)).toBe('Hello **world**');
  await expect(page.getByRole('textbox', { name: 'Markdown source' })).toHaveValue(
    'Hello **world**'
  );

  await page.getByRole('tab', { name: 'Email HTML' }).click();
  const html = await page.evaluate(async () => {
    const { renderEmail } = await import('/email.ts' as string);
    return renderEmail(window.playground.editor.getDocument());
  });
  expect(html).toContain('<strong>world</strong>');
  await expect(page.getByRole('textbox', { name: 'Email HTML' })).toHaveValue(html);

  await page.getByRole('tab', { name: 'Email', exact: true }).click();
  await expect(page.frameLocator('iframe[title="Email"]').locator('strong')).toHaveText('world');
});

test("the page's own styles stay out of the message", async ({ page }) => {
  await page.goto('/#elements');
  await page.getByRole('tab', { name: 'Email', exact: true }).click();
  const headings = (root: Element) =>
    Array.from(root.querySelectorAll('h1, h2, h3'), (element) => {
      const { fontSize, marginTop, boxSizing } = getComputedStyle(element);
      return `${element.tagName} ${fontSize} ${marginTop} ${boxSizing}`;
    });
  const email = page.frameLocator('iframe[title="Email"]').locator('body');
  await expect(email.locator('h2')).toHaveCount(2);
  expect(await body(page).evaluate(headings)).toEqual(await email.evaluate(headings));
});

test('inspecting keeps the focus and selection in the editor', async ({ page }) => {
  await openBlank(page);
  await page.keyboard.type('Hello');
  await page.keyboard.press('Shift+ArrowLeft');
  for (const name of ['Email', 'Email HTML', 'Host', 'Source']) {
    await page.getByRole('tab', { name, exact: true }).click();
    await expect(body(page)).toBeFocused();
  }
  await page.keyboard.type('p!');
  expect(await source(page)).toBe('Hellp!');
});

test('the inspector tabs work from the keyboard', async ({ page }) => {
  await openBlank(page);
  await page.getByRole('tab', { name: 'Source' }).focus();
  await page.keyboard.press('ArrowRight');
  const email = page.getByRole('tab', { name: 'Email', exact: true });
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Email', exact: true })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('tabpanel', { name: 'Host' })).toBeVisible();
});

test('drafts keep their own text and never share history', async ({ page }) => {
  await openBlank(page);
  await page.keyboard.type('mine');
  const draft = page.getByRole('combobox', { name: 'Draft' });
  await draft.selectOption({ label: 'Short email' });
  const sample = await source(page);
  expect(sample).toContain('**');
  await body(page).focus();
  await page.keyboard.press(`${mod}+z`);
  expect(await source(page)).toBe(sample);

  await draft.selectOption({ label: 'Blank' });
  expect(await source(page)).toBe('mine');
});

test('every sample loads its exact text', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const module = await import('/playground/samples.ts' as string);
    return module.samples as { id: string; name: string; text: string }[];
  });
  expect(samples.length).toBeGreaterThan(8);
  const draft = page.getByRole('combobox', { name: 'Draft' });
  for (const sample of samples) {
    await draft.selectOption({ label: sample.name });
    expect(await source(page), sample.name).toBe(sample.text);
  }
});

test('reset restores the sample and can be taken back', async ({ page }) => {
  await openBlank(page);
  await page.keyboard.type('keep me');
  await page.getByRole('button', { name: 'Reset draft' }).click();
  expect(await source(page)).toBe('');
  await page.getByRole('button', { name: 'Restore my text' }).click();
  expect(await source(page)).toBe('keep me');
  await expect(page.getByRole('button', { name: 'Restore my text' })).toBeHidden();
});

test('read-only stops edits and spelling follows its setting', async ({ page }) => {
  await openBlank(page);
  await page.keyboard.type('fixed');
  await expect(body(page)).toHaveAttribute('spellcheck', 'true');
  await page.getByLabel('Check spelling').uncheck();
  await expect(body(page)).toHaveAttribute('spellcheck', 'false');

  await page.getByLabel('Read-only').check();
  await body(page).click();
  await page.keyboard.type(' text');
  expect(await source(page)).toBe('fixed');
  await page.getByLabel('Read-only').uncheck();
  await body(page).click();
  await page.keyboard.press(`${mod}+ArrowDown`);
  await page.keyboard.type(' text');
  expect(await source(page)).toBe('fixed text');
});

test('clicking below the text puts the cursor at the end', async ({ page }) => {
  await openBlank(page);
  await page.keyboard.type('one');
  await page.getByRole('tab', { name: 'Source' }).focus();
  const surface = (await page.locator('#surface').boundingBox())!;
  await page.mouse.click(surface.x + 40, surface.y + surface.height - 20);
  await page.keyboard.type(' two');
  expect(await source(page)).toBe('one two');
});

for (const width of [320, 1280]) {
  test(`fits a ${width}px window in both themes and both widths`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#elements');
    const background = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    await page.getByRole('combobox', { name: 'Theme' }).selectOption('light');
    const light = await background();
    await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');
    expect(await background()).not.toBe(light);

    for (const option of ['Full', 'Narrow']) {
      await page.getByRole('combobox', { name: 'Width' }).selectOption({ label: option });
      const overflow = await page.evaluate(() =>
        [document.documentElement, document.querySelector('#surface')!].map(
          (element) => element.scrollWidth - element.clientWidth
        )
      );
      expect(overflow, option).toEqual([0, 0]);
    }
  });
}

test('links in the email view go nowhere', async ({ page, context }) => {
  await page.goto('/#elements');
  await page.getByRole('tab', { name: 'Email', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Email"]');
  await frame.locator('a').first().click();
  await frame
    .locator('a')
    .first()
    .click({ modifiers: [mod] });
  await frame.locator('a').first().click({ button: 'middle' });
  await expect(frame.locator('a').first()).toBeVisible();
  expect(context.pages()).toHaveLength(1);
});

test('forced colours still show the selected tab and the focused message', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openBlank(page);
  const underline = (name: string) =>
    page
      .getByRole('tab', { name, exact: true })
      .evaluate((tab) => getComputedStyle(tab).borderBottomColor);
  const canvas = await page.evaluate(() => {
    document.body.style.borderColor = 'Canvas';
    return getComputedStyle(document.body).borderBottomColor;
  });
  expect(await underline('Source')).not.toBe(canvas);
  expect(await underline('Email')).toBe(canvas);

  const outline = () =>
    page.locator('#composer').evaluate((composer) => getComputedStyle(composer).outlineStyle);
  expect(await outline()).toBe('solid');
  await page.getByRole('button', { name: 'Simulate send' }).focus();
  expect(await outline()).toBe('none');
});

// Where a line of `text` starts and ends on screen, at the middle of its height.
const lineBox = (page: Page, text: string) =>
  body(page).evaluate((root, wanted) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.textContent!.indexOf(wanted);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + wanted.length);
      const { left, right, top, height } = range.getBoundingClientRect();
      return { left, right, y: top + height / 2 };
    }
    throw new Error(`No line has ${wanted}`);
  }, text);

async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

async function openWith(page: Page, text: string) {
  await openBlank(page);
  await page.evaluate((value) => window.playground.editor.replaceDocument(value), text);
}

const lines = [
  { kind: 'paragraph', text: 'Venue booked', typed: 'X booked' },
  { kind: 'heading', text: '# Venue booked', typed: '# X booked' },
  { kind: 'list item', text: '- Venue booked', typed: '- X booked' },
  { kind: 'quote', text: '> Venue booked', typed: '> X booked' },
];

// The margin is the 20px inside each side of the surface.
async function dragFromMargin(page: Page, inset: number) {
  const { right, y } = await lineBox(page, 'Venue');
  const surface = (await page.locator('#surface').boundingBox())!;
  await drag(page, [surface.x + inset, y], [right, y]);
  await page.keyboard.type('X');
}

for (const { kind, text, typed } of lines) {
  for (const inset of [2, 19]) {
    test(`a drag from ${inset}px into the margin beside a ${kind} selects it`, async ({ page }) => {
      await openWith(page, `${text}\n\nend`);
      // The cursor is on another line, so this one hides its Markdown.
      await page.keyboard.press(`${mod}+ArrowDown`);
      await dragFromMargin(page, inset);
      expect(await source(page)).toBe(`${typed}\n\nend`);
    });
  }
}

test('a click in the margin goes to the line beside it, or below the text to the end', async ({
  page,
}) => {
  await openWith(page, 'one\ntwo');
  const { y } = await lineBox(page, 'one');
  const surface = (await page.locator('#surface').boundingBox())!;
  await page.mouse.click(surface.x + 5, y);
  await page.keyboard.type('X');
  expect(await source(page)).toBe('Xone\ntwo');
  await page.mouse.click(surface.x + 5, surface.y + surface.height - 5);
  await page.keyboard.type('Y');
  expect(await source(page)).toBe('Xone\ntwoY');
});

test('a drag from the margin takes the marker that the line is showing', async ({ page }) => {
  await openWith(page, '# Venue booked');
  await body(page).getByText('booked').click();
  await dragFromMargin(page, 5);
  expect(await source(page)).toBe('X booked');
});

test('a drag from the left margin also selects downwards', async ({ page }) => {
  await openWith(page, 'one\ntwo\nthree');
  const first = await lineBox(page, 'one');
  const last = await lineBox(page, 'two');
  await drag(page, [first.left - 5, first.y], [last.right, last.y]);
  await page.keyboard.type('X');
  expect(await source(page)).toBe('X\nthree');
});

test('a drag from the text into the left margin selects back to the start', async ({ page }) => {
  await openWith(page, 'Venue booked');
  const { left, right, y } = await lineBox(page, 'Venue');
  await drag(page, [right, y], [left - 5, y]);
  await page.keyboard.type('X');
  expect(await source(page)).toBe('X booked');
});

test('a drag from the right margin selects a right-to-left line from its start', async ({
  page,
}) => {
  await openWith(page, 'שלום עולם');
  const { left, right, y } = await lineBox(page, 'שלום');
  await drag(page, [right + 5, y], [left, y]);
  await page.keyboard.type('X');
  expect(await source(page)).toBe('X עולם');
});
