import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { renderEmail } from '../email.ts';
import { parse } from '../parser.ts';
import { differentFromBaseline, sameAsBaseline } from './corpus.ts';
import { assertLossless } from './outline.ts';

const frozen: { html: Record<string, string> } = JSON.parse(
  readFileSync(new URL('fixtures/current-renderer.json', import.meta.url), 'utf8')
);

/**
 * The historical renderer joins lines (decision D1 in the plan) and separates blocks with
 * margins. The shared renderer inserts line breaks and renders each blank line.
 */
const withoutSpacing = (html: string) =>
  html
    .replaceAll('<div><br></div>\n', '')
    .replaceAll('<br>\n', '\n')
    .replaceAll(/margin:[^;"]*/g, 'margin:0');

for (const [name, source] of Object.entries(sameAsBaseline)) {
  test(`matches the historical renderer: ${name}`, () => {
    const document = parse(source);
    assertLossless(document);
    assert.ok(source in frozen.html, `Missing historical output for ${name}`);
    assert.equal(withoutSpacing(renderEmail(document)), withoutSpacing(frozen.html[source]));
  });
}

for (const [reason, { source, html }] of Object.entries(differentFromBaseline)) {
  test(`differs from the historical renderer: ${reason}`, () => {
    assert.ok(source in frozen.html, `Missing historical output for ${reason}`);
    assert.equal(renderEmail(parse(source)), html);
    assert.notEqual(withoutSpacing(html), withoutSpacing(frozen.html[source]));
  });
}
