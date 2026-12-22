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
  // Built only on failure: large inputs have hundreds of thousands of nodes.
  const fail = (problem: string) =>
    assert.fail(`${problem} in ${node.kind} ${node.from}-${node.to} of ${JSON.stringify(source)}`);
  if (!('children' in node)) {
    if (node.from >= node.to) fail('empty or reversed leaf');
    if (node.kind === 'text' && /[\r\n]/.test(source.slice(node.from, node.to)))
      fail('line ending');
    return;
  }
  let position = node.from;
  for (const child of node.children) {
    if (child.from !== position) fail('gap or overlap');
    position = child.to;
    assertTiled(child, source);
  }
  if (position !== node.to) fail('missing end');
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
