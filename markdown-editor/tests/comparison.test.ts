import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { renderEmail } from '../email.ts';
import { parse } from '../parser.ts';
import { differentFromCurrent, sameAsCurrent } from './corpus.ts';
import { assertLossless } from './outline.ts';

const frozen: { html: Record<string, string> } = JSON.parse(
  readFileSync(new URL('fixtures/current-renderer.json', import.meta.url), 'utf8')
);

/**
 * The current renderer joins lines where the new one breaks them (decision D1 in the plan). It
 * separates blocks with margins, and the new one with a line for each blank line.
 */
const withoutSpacing = (html: string) =>
  html
    .replaceAll('<div><br></div>\n', '')
    .replaceAll('<br>\n', '\n')
    .replaceAll(/margin:[^;"]*/g, 'margin:0');

for (const [name, source] of Object.entries(sameAsCurrent)) {
  test(`matches the current renderer: ${name}`, () => {
    const document = parse(source);
    assertLossless(document);
    assert.ok(source in frozen.html, 'run node tests/freeze-current-renderer.ts');
    assert.equal(withoutSpacing(renderEmail(document)), withoutSpacing(frozen.html[source]));
  });
}

for (const [reason, { source, html }] of Object.entries(differentFromCurrent)) {
  test(`differs from the current renderer: ${reason}`, () => {
    assert.ok(source in frozen.html, 'run node tests/freeze-current-renderer.ts');
    assert.equal(renderEmail(parse(source)), html);
    assert.notEqual(withoutSpacing(html), withoutSpacing(frozen.html[source]));
  });
}
