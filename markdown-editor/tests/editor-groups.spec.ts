import { expect, test } from '@playwright/test';
import { mountEditor } from './editor-helpers.ts';

test('a long draft looks the same after edits as when it is opened', async ({ page }) => {
  await mountEditor(page, '');
  const problem = await page.evaluate(() => {
    let seed = 1;
    const random = (limit: number) => (seed = (seed * 48271) % 0x7fffffff) % limit;
    const parts = ['\n', '\n', '\n\n', 'text\n\n', '- item\n', '> quote\n', '# Title\n', '---\n']
      .concat(['```\n', '| a |\n|---|\n', '**bold**', '\n\n\n\n', '[r]', '[r]: http://a.test\n\n'])
      .concat('line\n\n'.repeat(120));
    const text = (count: number) =>
      Array.from({ length: count }, () => parts[random(parts.length - 1)]).join('');
    const mount = (source: string) =>
      window.harness.mount(document.body.appendChild(document.createElement('div')), {
        source,
        label: 'Copy',
        spellcheck: false,
        readOnly: false,
        onChange: () => undefined,
        onFiles: () => undefined,
      });
    /** Every block with its place on the page, without the groups. */
    const blocks = (host: Element) => {
      const root = host.querySelector('[role=textbox]')!;
      const { top } = root.getBoundingClientRect();
      const found = Array.from(root.querySelectorAll('*'))
        .filter(({ className }) => className !== 'md-group')
        .map((element) => {
          const [box] = element.getClientRects();
          const place = box ? [box.top - top, box.left, box.height].map(Math.round) : 'hidden';
          return [element.tagName, element.className, place].join();
        });
      return { found, text: root.textContent };
    };
    /** An offset at the start of a group, or up to four characters after or before it. */
    const nearGroup = (host: Element) => {
      const groups = host.querySelectorAll('.md-group');
      const range = document.createRange();
      range.setStart(groups[0], 0);
      range.setEndBefore(groups[random(groups.length)]);
      const { length } = range.toString();
      return Math.min(host.textContent!.length, Math.max(0, length + random(9) - 4));
    };
    for (let draft = 0; draft < 30; draft++) {
      let source = text(250 + random(300));
      const edited = mount(source);
      const editedHost = document.body.lastElementChild!;
      for (let edit = 0; edit < 20; edit++) {
        const from = random(2) ? random(source.length + 1) : nearGroup(editedHost);
        const to = Math.min(source.length, from + [0, 0, 1, 8, 20, 400, 3000][random(7)]);
        const before = source;
        source =
          source.slice(0, from) + (random(3) ? parts[random(parts.length)] : '') + source.slice(to);
        edited.replaceDocument(source);
        const fresh = mount(source);
        const freshHost = document.body.lastElementChild!;
        const [a, b] = [blocks(editedHost), blocks(freshHost)];
        fresh.destroy();
        freshHost.remove();
        if (a.text !== source) return JSON.stringify({ lost: true, before, source });
        const at = a.found.findIndex((block, i) => block !== b.found[i]);
        if (at >= 0 || a.found.length !== b.found.length)
          return JSON.stringify({ draft, edit, from, to, is: a.found[at], expected: b.found[at] });
      }
      edited.destroy();
      editedHost.remove();
    }
    return 'none';
  });
  expect(problem).toBe('none');
});

test('blank lines at the start stay above the first heading', async ({ page }) => {
  await mountEditor(page, '\n\n# Title');
  const [blank, title] = await page.evaluate(() =>
    ['.md-blank', 'h1'].map((selector) => document.querySelector(selector)!.getBoundingClientRect())
  );
  expect(blank.top).toBeLessThan(title.top - 10);
});

test('horizontal rules keep their spacing across groups, even inside quotes', async ({ page }) => {
  await mountEditor(page, '# Title\n' + '---\n'.repeat(98) + '> ---\n' + '---\n'.repeat(150));
  const tops = await page
    .locator('.md-rule')
    .evaluateAll((rules) => rules.map((rule) => rule.getBoundingClientRect().top));
  expect(tops[99] - tops[98]).toBeCloseTo(tops[98] - tops[97]);
});
