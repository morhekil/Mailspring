import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { closeApp, launchApp, prepareTestConfigDir, threads } from '../helpers';

const ACTIONS = ['replied', 'forwarded', 'redirected'];
const LABELS: Record<string, string[]> = {
  en: ['Replied', 'Forwarded', 'Redirected'],
  ar: ['تم الرد', 'تم التحويل', 'تمت إعادة التوجيه'],
};
const REDIRECT: Record<string, string> = { en: 'Redirect', ar: 'إعادة توجيه' };
const MARKED = 'message-000035';
const LONG_SUBJECT = 'Quarterly planning notes for every regional office '.repeat(6);
const THEMES = [
  'ui-light',
  'ui-dark',
  'ui-taiga',
  'ui-darkside',
  'ui-less-is-more',
  'ui-nightfall',
  'ui-daybreak',
  'ui-ubuntu',
];
/** Themes that set their own selected-row color, so that its text is readable on any accent. */
const READABLE_SELECTION_THEMES = ['ui-dark', 'ui-ubuntu'];
const SYSTEM_ACCENTS = {
  theme: null,
  blue: '#007aff',
  yellow: '#ffc600',
  orange: '#f7821b',
  green: '#62ba46',
  graphite: '#8c8c8c',
};
const ROW_TEXT = '.participants, .subject, .snippet, .timestamp';

/** Row 35 opens a conversation of three messages, and carries all three markers and a file. */
function markedProfile(language: string) {
  const configDir = prepareTestConfigDir({ groupByConversation: false });
  const file = path.join(configDir, 'config.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config['*'].core.intl = { language };
  fs.writeFileSync(file, JSON.stringify(config));

  const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
  try {
    const update = db.prepare('UPDATE Message SET data = ?, threadId = ? WHERE id = ?');
    const rows = db.prepare('SELECT id, data FROM Message').all() as { id: string; data: string }[];
    const { threadId } = JSON.parse(rows.find(({ id }) => id === MARKED)!.data);
    for (const { id, data } of rows) {
      const index = Number(id.slice(-2));
      const message = JSON.parse(data);
      message.replied = message.forwarded = message.redirected = index % 2 === 1;
      if (index === 31 || index === 34) message.threadId = threadId;
      if (id === MARKED) {
        message.subject = LONG_SUBJECT;
        message.files = [
          { id: 'plan', messageId: id, aid: 'mail1', filename: 'plan.pdf', size: 90000 },
        ];
      }
      update.run(JSON.stringify(message), message.threadId, id);
    }
  } finally {
    db.close();
  }
  return configDir;
}

/** Whether each marker is drawn whole, at a readable size, with nothing on top of it. */
const markerVisibility = (row: Locator) =>
  row.locator('.message-action-marker').evaluateAll((markers) =>
    markers.map((marker) => {
      const box = marker.querySelector('svg')!.getBoundingClientRect();
      let clipped = false;
      for (let el = marker.parentElement; el; el = el.parentElement) {
        if (getComputedStyle(el).overflowX === 'visible') continue;
        const edge = el.getBoundingClientRect();
        clipped = clipped || box.left < edge.left - 0.5 || box.right > edge.right + 0.5;
      }
      const covered = [0.1, 0.5, 0.9].some((x) => {
        const top = document.elementFromPoint(box.left + box.width * x, box.top + box.height / 2);
        return !marker.contains(top);
      });
      return {
        action: marker.getAttribute('data-action'),
        readable: box.width >= 10 && box.height >= 10,
        clipped,
        covered,
      };
    })
  );

const allVisible = ACTIONS.map((action) => ({
  action,
  readable: true,
  clipped: false,
  covered: false,
}));

/** Height of each icon's artwork above or below the middle of the first, in CSS pixels. */
const iconOffsets = (container: Locator) =>
  container.locator('.message-action-marker path').evaluateAll((paths) => {
    const centers = paths.map((path) => {
      const shape = (path as SVGPathElement).getBBox();
      const svg = path.closest('svg')!.getBoundingClientRect();
      return svg.top + ((shape.y + shape.height / 2) / 24) * svg.height;
    });
    return centers.map((center) => Number((center - centers[0]).toFixed(2)));
  });

/** Lowest contrast between the elements' text color and the colors layered behind them. */
const lowestContrast = (elements: Locator) =>
  elements.evaluateAll((all) => {
    const context = document
      .createElement('canvas')
      .getContext('2d', { willReadFrequently: true })!;
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return { rgb: [r, g, b], alpha: a / 255 };
    };
    const over = (top: number[], alpha: number, bottom: number[]) =>
      top.map((c, i) => c * alpha + bottom[i] * (1 - alpha));
    const luminance = (color: number[]) =>
      [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const c = color[i] / 255;
        return sum + weight * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      }, 0);
    return Math.min(
      ...all.map((element) => {
        let opacity = 1;
        const layers = [];
        for (let el: Element | null = element; el; el = el.parentElement) {
          const style = getComputedStyle(el);
          opacity *= Number(style.opacity);
          layers.unshift(rgba(style.backgroundColor));
          if (layers[0].alpha === 1) break;
        }
        const background = layers.reduce(
          (below, { rgb, alpha }) => over(rgb, alpha, below),
          [255, 255, 255]
        );
        const ink = rgba(getComputedStyle(element).color);
        const drawn = over(ink.rgb, ink.alpha * opacity, background);
        const [light, dark] = [luminance(drawn), luminance(background)].sort((a, b) => b - a);
        return Number(((light + 0.05) / (dark + 0.05)).toFixed(2));
      })
    );
  });

for (const language of ['en', 'ar']) {
  test.describe(`action markers in ${language === 'ar' ? 'a right-to-left' : 'a left-to-right'} launch`, () => {
    let app: ElectronApplication | undefined;
    let page: Page;
    let configDir = '';
    const row = () => page.locator(`[id="list-item-${MARKED}"]`);
    const rtl = language === 'ar';

    const layout = async (mode: string) => {
      await page.evaluate(
        (mode) => (window as any).$m.WorkspaceStore._onSelectLayoutMode(mode),
        mode
      );
      await expect(page.locator(`.layout-mode-${mode}`)).toBeVisible();
    };
    /** Switching layouts can clear the selection, and with it the reader. */
    const openMarked = async () => {
      await layout('split');
      await row().click();
      const collapsed = page.locator('#message-list .collapsed .message-action-marker');
      await expect(collapsed).not.toHaveCount(0);
      await page.mouse.move(5, 5);
    };
    /** Shows the list as single lines, at the given width or filling the window. */
    const wideList = async (density: string, width: number) => {
      await layout('splitVertical');
      const setListWidth = (maxWidth: string) =>
        page.evaluate((maxWidth) => {
          document.querySelector<HTMLElement>('.thread-list')!.style.maxWidth = maxWidth;
          window.dispatchEvent(new Event('resize'));
        }, maxWidth);
      // The list reads its row height as it changes between narrow and wide.
      await setListWidth('400px');
      await expect(page.locator('.thread-list-narrow')).toBeVisible();
      await page.evaluate((density) => {
        document
          .querySelectorAll<HTMLStyleElement>('style[source-path*="compact-thread-list"]')
          .forEach((style) => (style.media = density === 'compact' ? 'all' : 'not all'));
      }, density);
      await setListWidth(width ? `${width}px` : '');
      await expect(page.locator('.thread-list-wide')).toBeVisible();
    };
    /** Adds labels to every row through the region that Snooze adds its label to. */
    const showLabels = async (count: number) => {
      await page.evaluate((count) => {
        const { $m, require } = window as any;
        const React = require('react');
        const { MailLabel } = require('mailspring-component-kit');
        const TestLabels = () =>
          ['Planning', 'Travel', 'Invoices', 'Regional offices', 'Follow up', 'Quarterly']
            .slice(0, count)
            .map((displayName, i) =>
              React.createElement(MailLabel, {
                key: displayName,
                label: {
                  id: displayName,
                  displayName,
                  isLockedCategory: () => true,
                  hue: () => i * 55,
                },
              })
            );
        TestLabels.displayName = 'TestLabels';
        TestLabels.containerRequired = false;
        $m.ComponentRegistry.unregister(TestLabels);
        if (count) $m.ComponentRegistry.register(TestLabels, { role: 'Thread:MailLabel' });
      }, count);
      await expect(row().locator('.mail-label')).toHaveCount(count);
    };
    const capture = (name: string) =>
      page.screenshot({ path: test.info().outputPath(`${language}-${name}.png`) });

    test.beforeAll(async () => {
      expect(process.env.MAILSPRING_E2E_BACKGROUND).toBe('1');
      configDir = markedProfile(language);
      ({ electronApp: app, mainWindow: page } = await launchApp(configDir));
      await page.evaluate(() =>
        (window as any).AppEnv.config.set('core.appearance.useSystemAccent', false)
      );
    });
    test.afterAll(async () => closeApp(app, configDir));

    test('markers follow the reading direction beside their neighbors', async () => {
      await openMarked();
      const direction = await page.evaluate(
        () => getComputedStyle(document.querySelector('.thread-list')!).direction
      );
      expect(direction).toBe(rtl ? 'rtl' : 'ltr');
      for (const container of [row(), page.locator('#message-list [aria-current="true"]')]) {
        const left = await container
          .locator('.message-action-marker')
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
        expect(left).toEqual([...left].sort((a, b) => (rtl ? b - a : a - b)));
        expect(await markerVisibility(container)).toEqual(allVisible);
        const markers = container.locator('.message-action-marker');
        for (const attribute of ['aria-label', 'title']) {
          const labels = await markers.evaluateAll(
            (els, attribute) => els.map((el) => el.getAttribute(attribute)),
            attribute
          );
          expect.soft(labels).toEqual(LABELS[language]);
        }
        for (const offset of await iconOffsets(container)) {
          expect.soft(Math.abs(offset)).toBeLessThan(0.25);
        }
      }
      const gap = await page
        .locator('.message-header-right')
        .last()
        .evaluate((header) => {
          const markers = header.querySelector('.message-action-markers')!.getBoundingClientRect();
          const time = header.querySelector('.message-time')!.getBoundingClientRect();
          return Math.max(time.left - markers.right, markers.left - time.right);
        });
      expect(gap).toBeGreaterThanOrEqual(4);
      expect(gap).toBeLessThanOrEqual(12);
      await capture('split');
    });

    test('markers fit the narrowest list', async () => {
      await openMarked();
      const column = page.locator('.column-ThreadList');
      const box = (await column.boundingBox())!;
      // The resizer measures from the column's left edge in both directions.
      await page.mouse.move(rtl ? box.x : box.x + box.width, box.y + 300);
      await page.mouse.down();
      await page.mouse.move(box.x + 20, box.y + 300, { steps: 5 });
      await page.mouse.up();
      await expect.poll(async () => Math.round((await column.boundingBox())!.width)).toBe(100);
      await page.mouse.move(5, 5);
      await capture('minimum-width');
      expect(await markerVisibility(row())).toEqual(allVisible);
      await expect(row().locator('.participants')).toBeVisible();

      await row()
        .locator('.thread-injected-mail-labels')
        .evaluate((labels) => {
          const label = document.createElement('div');
          label.className = 'mail-label';
          label.textContent = 'Quarterly planning';
          labels.append(label);
        });
      expect(await markerVisibility(row())).toEqual(allVisible);
      await row()
        .locator('.mail-label')
        .evaluate((label) => label.remove());
    });

    test('the reader menu shows the redirect marker beside Redirect', async () => {
      await openMarked();
      const message = page.locator('#message-list [aria-current="true"]');
      await message.locator('.message-actions-wrap .secondary-picker').click();
      const items = message.locator('.message-actions-wrap .menu .item');
      const redirect = items.filter({ hasText: REDIRECT[language] });
      await capture('reader-menu');
      const shape = (scope: Locator) => scope.locator('path').getAttribute('d', { timeout: 2_000 });
      expect(await shape(redirect)).toBe(
        await shape(message.locator('.message-action-marker[data-action="redirected"]'))
      );
      const icons = await items.evaluateAll((all) =>
        all.map((item) => {
          const icon = item.querySelector('svg, img')!;
          const box = icon.getBoundingClientRect();
          const style = getComputedStyle(icon);
          const label = document.createRange();
          label.selectNodeContents(icon.parentElement!);
          label.setStartAfter(icon);
          const text = label.getBoundingClientRect();
          return {
            left: box.left,
            width: box.width,
            gap: Math.max(text.left - box.right, box.left - text.right),
            color: icon.matches('svg') ? style.color : style.backgroundColor,
          };
        })
      );
      expect(icons).toEqual(icons.map(() => icons[0]));
      await page.keyboard.press('Escape');
      await page.mouse.click(5, 5);
    });

    for (const { density, width } of [
      { density: 'compact', width: 545 },
      { density: 'compact', width: 0 },
      { density: 'standard', width: 545 },
      { density: 'standard', width: 0 },
    ]) {
      test(`hovering a ${density} ${width || 'full width'} row keeps markers and all quick actions`, async () => {
        await wideList(density, width);
        for (const snooze of [false, true]) {
          // Snooze needs a signed-in identity, so its package stays off in this profile.
          await page.evaluate((snooze) => {
            const { AppEnv, $m } = window as any;
            const { resourcePath } = AppEnv.getLoadSettings();
            const file = `${resourcePath}/internal_packages/thread-snooze/lib/snooze-buttons`;
            const { QuickActionSnooze } = require(file);
            if (snooze) {
              $m.ComponentRegistry.register(QuickActionSnooze, { role: 'ThreadListQuickAction' });
            } else {
              $m.ComponentRegistry.unregister(QuickActionSnooze);
            }
          }, snooze);
          for (const selected of [false, true]) {
            const marked = row().locator('.list-column-Participants');
            await (selected ? marked : page.locator('#list-item-message-000033')).click();
            await expect(row()).toHaveClass(selected ? /focused/ : /^((?!focused).)*$/);
            await marked.hover();
            const actions = row().locator('.list-column-HoverActions .action');
            await expect(actions).toHaveCount(snooze ? 3 : 2);
            const { height } = (await row().boundingBox())!;
            expect(height).toBe(density === 'compact' ? 22 : 36);
            const state = `${snooze ? '-snooze' : ''}${selected ? '-selected' : ''}`;
            await capture(`hover-${density}-${width || 'full'}${state}`);
            expect.soft(await markerVisibility(row()), state).toEqual(allVisible);
            for (const action of await actions.all()) await action.click({ trial: true });
          }
        }
      });
    }

    for (const list of ['split', 'standard', 'compact']) {
      test(`markers are as far from a label as labels are from each other in the ${list} list`, async () => {
        await openMarked();
        if (list !== 'split') await wideList(list, 0);
        const spacing: Record<string, object> = {};
        for (const count of [0, 1, 6]) {
          await showLabels(count);
          await page.mouse.move(5, 5);
          await capture(`labels-${list}-${count}`);
          const gaps = await row().evaluate((row) => {
            const parts = row.querySelectorAll(
              '.message-action-markers, .mail-label, .details .subject'
            );
            const boxes = [...parts].map((part) => part.getBoundingClientRect());
            return boxes
              .slice(1)
              .map((box, i) => Math.max(box.left - boxes[i].right, boxes[i].left - box.right))
              .map((gap) => Number(gap.toFixed(2)));
          });
          spacing[`${count} labels`] = gaps;
          if (count) expect.soft(gaps, `${count} labels`).toEqual(gaps.map(() => 6));
          expect.soft(await markerVisibility(row()), `${count} labels`).toEqual(allVisible);

          await row().locator('.participants').hover();
          await capture(`labels-${list}-${count}-hover`);
          expect.soft(await markerVisibility(row()), `${count}, hover`).toEqual(allVisible);
          const actions = row().locator('.list-column-HoverActions .action');
          for (const action of await actions.all()) await action.click({ trial: true });
        }
        await showLabels(0);
        fs.writeFileSync(
          test.info().outputPath(`${language}-label-spacing-${list}.json`),
          JSON.stringify(spacing, null, 2)
        );
      });
    }

    test('markers reach 3:1 contrast in every theme', async () => {
      await openMarked();
      const contrast: Record<string, number> = {};
      for (const theme of THEMES) {
        await page.evaluate(
          (theme) => (window as any).AppEnv.config.set('core.theme', theme),
          theme
        );
        await page.waitForTimeout(400);
        for (const [place, selector] of [
          ['selected row', '.list-item.focused'],
          ['row', '.list-item:not(.focused)'],
          ['collapsed message', '#message-list .collapsed'],
          ['expanded message', '#message-list [aria-current="true"]'],
        ]) {
          const markers = page.locator(`${selector} .message-action-marker`);
          await expect(markers).not.toHaveCount(0);
          contrast[`${theme} ${place}`] = await lowestContrast(markers);
        }
        await capture(theme);
      }
      fs.writeFileSync(
        test.info().outputPath(`${language}-contrast.json`),
        JSON.stringify(contrast, null, 2)
      );
      expect(Object.entries(contrast).filter(([, ratio]) => ratio < 3)).toEqual([]);
    });

    test('selected rows stay readable in Dark and Ubuntu with any system accent', async () => {
      const text: Record<string, number> = {};
      const markers: Record<string, number> = {};
      const measure = async (state: string, selector: string) => {
        text[state] = await lowestContrast(page.locator(selector).locator(ROW_TEXT));
        markers[state] = await lowestContrast(
          page.locator(selector).locator('.message-action-marker')
        );
      };
      const setAccent = (accent: string | null) =>
        page.evaluate((accent) => {
          const { AppEnv } = window as any;
          AppEnv.themes._systemAccentColor = accent;
          AppEnv.config.set('core.appearance.useSystemAccent', !!accent);
          AppEnv.themes.applySystemAccent();
        }, accent);
      const setBlurred = (blurred: boolean) =>
        page.evaluate((blurred) => document.body.classList.toggle('is-blurred', blurred), blurred);

      for (const mode of ['split', 'splitVertical']) {
        await openMarked();
        await layout(mode);
        await row().locator('.participants').click();
        await page.mouse.move(5, 5);
        for (const theme of READABLE_SELECTION_THEMES) {
          await page.evaluate(
            (theme) => (window as any).AppEnv.config.set('core.theme', theme),
            theme
          );
          await page.waitForTimeout(400);
          for (const [name, accent] of Object.entries(SYSTEM_ACCENTS)) {
            await setAccent(accent);
            const state = `${theme} ${mode} ${name}`;
            await measure(state, '.list-item.focused');
            if (name === 'theme' || name === 'yellow')
              await capture(`selected-${state.replace(/ /g, '-')}`);
            await setBlurred(true);
            await measure(`${state}, inactive window`, '.list-item.focused');
            await setBlurred(false);
          }
          await setAccent(null);
        }
      }
      fs.writeFileSync(
        test.info().outputPath(`${language}-selected-contrast.json`),
        JSON.stringify({ text, markers }, null, 2)
      );
      expect.soft(Object.entries(markers).filter(([, ratio]) => ratio < 3)).toEqual([]);
      expect.soft(Object.entries(text).filter(([, ratio]) => ratio < 4.5)).toEqual([]);
    });
  });
}
