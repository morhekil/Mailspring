import { expect, test, type Page } from '@playwright/test';
import { expectFaithful, marked, mountEditor, select } from './editor-helpers.ts';

async function openElements(page: Page, theme = 'light') {
  await page.goto('/#elements');
  await page.getByRole('combobox', { name: 'Theme' }).selectOption(theme);
}

const body = (page: Page) => page.getByRole('textbox', { name: 'Message body' });

test('T9.4 exposes a labelled multiline text box and hides drawn bullet glyphs', async ({
  page,
}) => {
  await openElements(page);
  await expect(body(page)).toHaveAttribute('aria-multiline', 'true');
  await expect(body(page)).toHaveJSProperty('isContentEditable', true);
  const announced = await body(page).ariaSnapshot();
  expect(announced).not.toMatch(/[•◦▪]/);
});

test('ordered lists expose the displayed ordinals until their source markers are revealed', async ({
  page,
}) => {
  const draft = '- bullet\n\n5. five\n5. six\n\n   9) nested\n   9) ten';
  await mountEditor(page, draft);
  const cdp = await page.context().newCDPSession(page);
  const ordinals = async () => {
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    return nodes
      .filter(({ ignored, role }) => !ignored && role?.value === 'ListMarker')
      .map(({ name }) => name?.value.trim());
  };
  await expect(body(page).getByRole('listitem')).toHaveCount(5);
  expect(await ordinals()).toEqual(['5.', '6.', '9.', '10.']);

  await select(page, draft.replace('six', 's|ix'));
  await page.keyboard.press('Home');
  await page.keyboard.press('Home');
  expect(await marked(page)).toBe(draft.replace('5. six', '|5. six'));
  expect(await ordinals()).toEqual(['5.', '9.', '10.']);
  const second = body(page).getByRole('listitem').nth(2);
  await expect(second.getByRole('listitem')).toHaveCount(2);
  const revealed = await second.ariaSnapshot();
  expect(revealed.match(/5\./g)).toHaveLength(1);
  expect(revealed).not.toContain('6.');
  expect(revealed).toContain('six');
  await expectFaithful(page);
});

for (const theme of ['light', 'dark']) {
  test(`T9.5 revealed markers have 3:1 contrast in the ${theme} theme`, async ({ page }) => {
    await openElements(page, theme);
    await body(page).focus();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    const contrasts = await body(page).evaluate((root) => {
      const canvas = document.createElement('canvas').getContext('2d', {
        willReadFrequently: true,
      })!;
      // Painting resolves every CSS colour format to the sRGB pixel a reader sees.
      const paint = (...colors: string[]) => {
        for (const color of colors) {
          canvas.fillStyle = color;
          canvas.fillRect(0, 0, 1, 1);
        }
        return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const luminance = (rgb: number[]) => {
        const [r, g, b] = rgb.map((value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const surface = getComputedStyle(document.querySelector('#surface')!).backgroundColor;
      const page = getComputedStyle(document.querySelector('#composer')!).backgroundColor;
      const background = paint(page, surface);
      const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const found = new Map<string, number>();
      while (nodes.nextNode()) {
        const parent = nodes.currentNode.parentElement!;
        const { color, fontSize } = getComputedStyle(parent);
        if (!nodes.currentNode.nodeValue!.trim() || !parent.checkVisibility()) continue;
        if (fontSize === '0px') continue;
        const [a, b] = [luminance(paint(page, surface, color)), luminance(background)];
        found.set(color, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
      }
      return [...found];
    });
    expect(contrasts.length, 'text, markers and links differ').toBe(3);
    for (const [color, contrast] of contrasts) {
      expect(contrast, color).toBeGreaterThanOrEqual(3);
    }
  });
}

test('T9.3 lines, quotes and lists follow the direction of their text', async ({ page }) => {
  await page.goto('/harness.html');
  const measure = (dir: string) =>
    page.evaluate((dir) => {
      const host = document.querySelector<HTMLElement>('#host')!;
      host.replaceChildren();
      host.dir = dir;
      host.style.width = '500px';
      const ignore = () => undefined;
      window.harness.mount(host, {
        source:
          'Latin.\n\nעברית.\nmixed.\n\n> ציטוט.\n\n- פריט.\n\n# כותרת.\n\n> quoted.\n\n- listed.\n\n> - רשימה.',
        label: 'Message body',
        spellcheck: false,
        readOnly: false,
        onChange: ignore,
        onFiles: ignore,
      });
      const root = host.querySelector('[role=textbox]')!;
      const pane = root.getBoundingClientRect();
      const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const sides: Record<string, string> = {};
      while (nodes.nextNode()) {
        for (const { 0: line, index } of nodes.currentNode.nodeValue!.matchAll(/[^\s>#-]+/g)) {
          const box = (from: number, to: number) => {
            const range = document.createRange();
            range.setStart(nodes.currentNode, index + from);
            range.setEnd(nodes.currentNode, index + to);
            return range.getBoundingClientRect();
          };
          const word = box(0, line.length);
          const stop = box(line.length - 1, line.length);
          const side = word.left - pane.left < pane.right - word.right ? 'left' : 'right';
          sides[line] = `${side}, reads ${stop.left > word.left + 1 ? 'ltr' : 'rtl'}`;
        }
      }
      const boxes = Array.from(root.querySelectorAll('blockquote, ul'), (box) => {
        const style = getComputedStyle(box);
        const isLeft = style.borderLeftWidth === '2px' || style.paddingLeft === '40px';
        return `${box.tagName} ${isLeft ? 'left' : 'right'}`;
      });
      const bullets = Array.from(root.querySelectorAll('.md-bullet'), (bullet) =>
        getComputedStyle(bullet, '::before').left === '0px' ? 'left' : 'right'
      );
      return { sides, boxes, bullets };
    }, dir);
  const sides = {
    'Latin.': 'left, reads ltr',
    'עברית.': 'right, reads rtl',
    'mixed.': 'left, reads ltr',
    'ציטוט.': 'right, reads rtl',
    'פריט.': 'right, reads rtl',
    'כותרת.': 'right, reads rtl',
    'quoted.': 'left, reads ltr',
    'listed.': 'left, reads ltr',
    'רשימה.': 'right, reads rtl',
  };
  const boxes = [
    'BLOCKQUOTE right',
    'UL right',
    'BLOCKQUOTE left',
    'UL left',
    'BLOCKQUOTE right',
    'UL right',
  ];
  const bullets = ['right', 'left', 'right'];
  expect(await measure('ltr')).toEqual({ sides, boxes, bullets });
  expect(await measure('rtl')).toEqual({ sides, boxes, bullets });
});
