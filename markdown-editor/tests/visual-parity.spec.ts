import { expect, test, type Locator, type Page } from '@playwright/test';
import { samples } from '../playground/samples.ts';

const paneWidth = 560;
const spacing = samples.find(({ id }) => id === 'spacing')!.text;

interface TextBox {
  top: number;
  left: number;
  height: number;
  font: string;
  decoration: string;
  border: string;
}

/** Shows a draft in the blurred editor and, at the same width, its email in viewer styles. */
async function showBoth(page: Page, source: string) {
  await page.goto('/harness.html');
  await page.evaluate(
    async ({ source, paneWidth }) => {
      const { mount, parse, renderEmail } = window.harness;
      const host = document.querySelector<HTMLElement>('#host')!;
      host.style.width = `${paneWidth}px`;
      const ignore = () => undefined;
      Object.assign(window, {
        editor: mount(host, {
          source,
          label: 'Message body',
          spellcheck: false,
          readOnly: false,
          onChange: ignore,
          onFiles: ignore,
        }),
      });
      const frame = document.createElement('iframe');
      frame.id = 'viewer';
      frame.style.cssText = `width:${paneWidth}px;height:2000px;border:0;display:block`;
      frame.srcdoc =
        '<!doctype html><link rel="stylesheet" href="/playground/viewer.css"><body>' +
        renderEmail(parse(source));
      const loaded = new Promise((resolve) => frame.addEventListener('load', resolve));
      document.body.append(frame);
      await loaded;
    },
    { source, paneWidth }
  );
}

/** Finds each text in both panes. Positions are relative to the first text. */
async function measure(page: Page, texts: string[]) {
  return page.evaluate((texts) => {
    const inspect = (root: HTMLElement) => {
      const find = (text: string) => {
        const nodes = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (nodes.nextNode()) {
          const node = nodes.currentNode as Text;
          const start = node.data.indexOf(text);
          const range = root.ownerDocument.createRange();
          if (start === -1) continue;
          range.setStart(node, start);
          range.setEnd(node, start + text.length);
          const { top, left, height } = range.getBoundingClientRect();
          if (height === 0) continue;
          const style = getComputedStyle(node.parentElement!);
          let border = '';
          let decoration = '';
          for (let at: HTMLElement | null = node.parentElement; at && at !== root; ) {
            const { borderLeftWidth, borderLeftColor, textDecorationLine } = getComputedStyle(at);
            if (borderLeftWidth !== '0px' && !border && at.tagName !== 'TD' && at.tagName !== 'TH')
              border = `${borderLeftWidth} ${borderLeftColor} at ${Math.round(
                at.getBoundingClientRect().left - root.getBoundingClientRect().left
              )}`;
            if (textDecorationLine !== 'none') decoration = textDecorationLine;
            at = at.parentElement;
          }
          return {
            top,
            left: left - root.getBoundingClientRect().left,
            height,
            font: [
              style.fontFamily,
              style.fontSize,
              style.fontWeight,
              style.fontStyle,
              style.lineHeight,
            ].join(' | '),
            decoration,
            border,
          };
        }
        throw new Error(`"${text}" is not visible in ${root.tagName}`);
      };
      const boxes = texts.map(find);
      return boxes.map((box) => ({ ...box, top: box.top - boxes[0].top }));
    };
    const frame = document.querySelector<HTMLIFrameElement>('#viewer')!;
    return {
      editor: inspect(document.querySelector<HTMLElement>('[role=textbox]')!),
      viewer: inspect(frame.contentDocument!.body),
    };
  }, texts);
}

/** Clicks the middle of a text. Hidden syntax shares its element, so locators miss it. */
async function clickText(page: Page, text: string) {
  const point = await page.getByRole('textbox').evaluate((root, text) => {
    const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) {
      const start = nodes.currentNode.nodeValue!.indexOf(text);
      if (start === -1) continue;
      const range = document.createRange();
      range.setStart(nodes.currentNode, start);
      range.setEnd(nodes.currentNode, start + text.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      if (height > 0) return { x: x + width / 2, y: y + height / 2 };
    }
    throw new Error(`"${text}" is not visible`);
  }, text);
  await page.mouse.click(point.x, point.y);
}

/** The colours down the middle of an element, since inset borders paint what CSS won't report. */
async function paintedColumn(page: Page, element: Locator) {
  const { x, y, width, height } = (await element.boundingBox())!;
  const clip = { x: x + width / 2, y: Math.floor(y) - 2, width: 1, height: height + 4 };
  const image = await page.screenshot({ clip });
  return page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.drawImage(bitmap, 0, 0);
    const colors = Array.from(
      { length: bitmap.height },
      (_, row) => `${canvas.getImageData(0, row, 1, 1).data}`
    );
    return colors.filter((color, row) => color !== colors[row - 1]);
  }, Array.from(image));
}

function expectClose(
  { editor, viewer }: { editor: TextBox[]; viewer: TextBox[] },
  texts: string[],
  axis: 'top' | 'left',
  tolerance: number
) {
  const differences = texts
    .map((text, i) => ({ text, difference: editor[i][axis] - viewer[i][axis] }))
    .filter(({ difference }) => Math.abs(difference) > tolerance);
  expect(differences).toEqual([]);
}

test('T6.1, T6.2 and T6.8 text has the same font in the editor and the viewer', async ({
  page,
}) => {
  const texts =
    'plain,strong,slanted,struck,mono,linked,address.example,One,Two,Three,Four,Five,Six'.split(
      ','
    );
  await showBoth(
    page,
    'plain **strong** *slanted* ~~struck~~ `mono` [linked](https://example.com) ' +
      '<https://address.example>\n\n# One\n\n## Two\n\n### Three\n\n' +
      '#### Four\n\n##### Five\n\n###### Six'
  );
  const { editor, viewer } = await measure(page, texts);
  for (const [i, text] of texts.entries()) {
    expect(editor[i].font, text).toBe(viewer[i].font);
    expect(editor[i].decoration, text).toBe(viewer[i].decoration);
  }
});

test('T6.3 every block starts where the viewer puts it', async ({ page }) => {
  const texts =
    'First paragraph,Second paragraph,One,Two,Three,item,nested,ordered,quoted,again,fenced,' +
    'indented,a,c,Last paragraph';
  await showBoth(page, spacing);
  // Single letters also occur inside words, so the table is measured by its own elements.
  const names = texts.split(',').filter((text) => text.length > 1);
  expectClose(await measure(page, names), names, 'top', 2);
});

test('T6.4 and T6.5 gaps between paragraphs and after headings match', async ({ page }) => {
  for (const source of ['Alpha\n\nBravo', '## Alpha\nBravo', 'Alpha\nBravo\nCharlie']) {
    const texts = source.match(/[A-Z]\w+/g)!;
    await showBoth(page, source);
    expectClose(await measure(page, texts), texts, 'top', 1);
  }
});

test('T6.6 lists have the same indentation and nested lists are tight', async ({ page }) => {
  const texts = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
  await showBoth(
    page,
    '- alpha\n  - bravo\n    - charlie\n- delta\n\nbetween\n\n1. echo\n   1. foxtrot'
  );
  const measured = await measure(page, texts);
  expectClose(measured, texts, 'left', 2);
  expectClose(measured, texts, 'top', 2);
});

test('T6.7 quotes have the same offset and border', async ({ page }) => {
  const texts = ['alpha', 'bravo'];
  await showBoth(page, '> alpha\n>\n> > bravo');
  const measured = await measure(page, texts);
  expectClose(measured, texts, 'left', 1);
  expect(measured.editor.map(({ border }) => border)).toEqual(
    measured.viewer.map(({ border }) => border)
  );
});

test('T6.9 single newlines start new lines in both', async ({ page }) => {
  const texts = ['alpha', 'bravo', 'charlie'];
  await showBoth(page, texts.join('\n'));
  const { editor, viewer } = await measure(page, texts);
  for (const boxes of [editor, viewer]) {
    expect(boxes[1].top).toBeGreaterThan(15);
    expect(boxes[2].top).toBeCloseTo(boxes[1].top * 2, 0);
  }
});

test('T6.10 long text wraps without a horizontal scrollbar', async ({ page }) => {
  await showBoth(
    page,
    `${'word '.repeat(80)}\n\n${'x'.repeat(300)}\n\n[link](https://example.com/${'y'.repeat(300)})` +
      `\n\n\`\`\`\n${'z'.repeat(300)}\n\`\`\``
  );
  const overflow = () =>
    page.getByRole('textbox').evaluate((root) => root.scrollWidth - root.clientWidth);
  expect(await overflow()).toBe(0);
  await clickText(page, 'link');
  expect(await overflow(), 'with the long address revealed').toBe(0);
});

test('T6.11 every blank line takes up a line in both, wherever the cursor is', async ({ page }) => {
  const texts = ['Alpha', 'Bravo'];
  let gap = 0;
  for (const count of [1, 2, 3, 5]) {
    await showBoth(page, `Alpha\n${'\n'.repeat(count)}Bravo`);
    const resting = await measure(page, texts);
    expectClose(resting, texts, 'top', 1);
    expect(resting.editor[1].top).toBeGreaterThan(gap + 21);
    gap = resting.editor[1].top;

    await clickText(page, 'Alpha');
    await page.keyboard.press('ArrowDown');
    expect((await measure(page, texts)).editor).toEqual(resting.editor);
  }
});

test('T6.12 an untouched code block is as tall as the one in the viewer', async ({ page }) => {
  await showBoth(page, 'Alpha\n\n```js\none\ntwo\n```\n\nBravo\n\n    three\n\nCharlie');
  const texts = ['Alpha', 'one', 'two', 'Bravo', 'three', 'Charlie'];
  const measured = await measure(page, texts);
  expectClose(measured, texts, 'top', 2);
  expectClose(measured, texts, 'left', 1);
});

test('T6.13 an untouched table has the rows, cells and position of the viewer', async ({
  page,
}) => {
  await showBoth(
    page,
    'Alpha\n\n| North | South |\n| :-: | --: |\n| **East** | `West` |\n| Up | |\n\nBravo'
  );
  const tables = await page.evaluate(() => {
    const read = (root: ParentNode) =>
      Array.from(root.querySelectorAll('tr'), (row) =>
        Array.from(
          row.querySelectorAll<HTMLElement>('th, td'),
          (cell) => `${cell.innerText.trim()} ${getComputedStyle(cell).textAlign}`
        )
      );
    const frame = document.querySelector<HTMLIFrameElement>('#viewer')!;
    return [read(document.querySelector('[role=textbox]')!), read(frame.contentDocument!)];
  });
  expect(tables[1]).toHaveLength(3);
  expect(tables[0]).toEqual(tables[1]);
  const texts = ['Alpha', 'North', 'South', 'East', 'West', 'Bravo'];
  const measured = await measure(page, texts);
  expectClose(measured, texts, 'top', 2);
  expectClose(measured, texts, 'left', 2);

  await clickText(page, 'East');
  await expect(page.getByRole('textbox')).toContainText('| :-: | --: |');
});

test('T6.14 rules are drawn and Setext underlines are hidden', async ({ page }) => {
  await showBoth(page, 'Alpha\n\n---\n\nBravo\n===\n\nCharlie');
  const texts = ['Alpha', 'Bravo', 'Charlie'];
  expectClose(await measure(page, texts), texts, 'top', 2);
  const visible = await page.getByRole('textbox').innerText();
  expect(visible).not.toMatch(/---|===/);

  const rule = await paintedColumn(page, page.locator('.md-rule'));
  expect(rule).toEqual(await paintedColumn(page, page.frameLocator('#viewer').locator('hr')));
});

test('a touched table shows one line for each source line', async ({ page }) => {
  await showBoth(page, 'Alpha\n\n| North | South |\n| - | - |\n| East | West |\n\nBravo');
  await clickText(page, 'East');
  const table = page.getByRole('textbox').locator('table');
  await expect
    .poll(async () => (await table.innerText()).trim().split(/\n+/))
    .toEqual(['| North | South |', '| - | - |', '| East | West |']);
  const { height } = (await table.boundingBox())!;
  expect(height).toBeCloseTo(3 * 21.75, 0);
});

test('a revealed list marker takes the place of the drawn one', async ({ page }) => {
  await showBoth(page, 'Alpha\n\n- bravo\n\n9. charlie\n10. delta');
  const lefts = async () => (await measure(page, ['bravo', 'charlie', 'delta'])).editor;
  const drawn = await lefts();
  for (const text of ['bravo', 'charlie', 'delta']) {
    await clickText(page, text);
    // The second press goes from the text to the marker in front of it.
    await page.keyboard.press('Home');
    await page.keyboard.press('Home');
    const revealed = page.locator('.md-prefix.md-on');
    await expect(revealed).toHaveCount(1);
    const overlapsText = await revealed.evaluate((marker) => {
      const range = document.createRange();
      range.selectNodeContents(marker);
      return (
        range.getBoundingClientRect().right > marker.parentElement!.getBoundingClientRect().left
      );
    });
    expect(overlapsText).toBe(false);
    expect((await lefts()).map(({ left }) => left)).toEqual(drawn.map(({ left }) => left));
  }
});
