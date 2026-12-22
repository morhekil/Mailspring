import assert from 'node:assert/strict';
import { parse } from '../parser.ts';
import type { MarkdownDocument, MarkdownElement, MarkdownLeaf, MarkdownNode } from '../parser.ts';

/**
 * Writes the tree as one line, so a fixture states node kinds and exact source slices together:
 * `"text"`, `<marker>`, `kind"slice"` for other leaves and `kind(attributes)[children]` for elements.
 */
export function outline(source: string): string {
  const document = parse(source);
  assertLossless(document);
  return document.children.map((node) => describe(node, source)).join(' ');
}

export function leaves(node: MarkdownDocument | MarkdownNode): MarkdownLeaf[] {
  return 'children' in node ? node.children.flatMap(leaves) : [node];
}

export function assertLossless(document: MarkdownDocument) {
  assert.equal(document.from, 0);
  assert.equal(document.to, document.source.length);
  assertTiled(document, document.source);
  assert.equal(
    leaves(document)
      .map((leaf) => document.source.slice(leaf.from, leaf.to))
      .join(''),
    document.source
  );
}

function assertTiled(node: MarkdownDocument | MarkdownNode, source: string) {
  const where = `${node.kind} ${node.from}-${node.to} of ${JSON.stringify(source)}`;
  if (!('children' in node)) {
    assert.ok(node.from < node.to, `empty or reversed leaf ${where}`);
    if (node.kind === 'text')
      assert.doesNotMatch(source.slice(node.from, node.to), /[\r\n]/, where);
    return;
  }
  let position = node.from;
  for (const child of node.children) {
    assert.equal(child.from, position, `gap or overlap in ${where}`);
    position = child.to;
    assertTiled(child, source);
  }
  assert.equal(position, node.to, `children do not fill ${where}`);
}

function describe(node: MarkdownNode, source: string): string {
  if ('children' in node) {
    const children = node.children.map((child) => describe(child, source)).join(' ');
    return `${node.kind}${attributes(node)}[${children}]`;
  }
  const slice = JSON.stringify(source.slice(node.from, node.to));
  const value = node.value === undefined ? '' : `=${JSON.stringify(node.value)}`;
  if (node.kind === 'text') return slice + value;
  if (node.kind === 'marker') return `<${slice.slice(1, -1)}>`;
  return node.kind + slice;
}

function attributes(node: MarkdownElement): string {
  const structural = ['kind', 'from', 'to', 'children'];
  const values = Object.entries(node).filter(
    ([key, value]) => !structural.includes(key) && value !== ''
  );
  return values.length ? `(${values.map(([key, value]) => `${key}=${value}`).join(' ')})` : '';
}
