import { parseCharacterReference } from './entities.ts';

export interface LinkTarget {
  href: string;
  title: string;
}

/** Link definitions, and how many characters their use can still add to the mail. */
export class References {
  private targets = new Map<string, LinkTarget>();
  private budget: number;

  constructor(source: string) {
    this.budget = Math.max(100_000, source.length);
  }

  /** The first definition of a label wins. */
  define(label: string, target: LinkTarget) {
    if (!this.targets.has(label)) this.targets.set(label, target);
  }

  /** Without a limit, repeating a short label for a long URL makes the mail grow quadratically. */
  resolve(label: string): LinkTarget | undefined {
    const target = this.targets.get(label);
    const cost = target ? target.href.length + target.title.length : 0;
    if (cost > this.budget) return undefined;
    this.budget -= cost;
    return target;
  }
}

const label = /\[((?:[^[\]\\]|\\[^]){0,999})\]/y;
const lineTail = /[ \t]*(?:\n|$)/y;
const optionalSpace = /[ \t\n]*/y;
const angleDestination = /<((?:[^<>\\\n]|\\.)*)>/y;
const title =
  /"([^"\\]*(?:\\[^][^"\\]*)*)"|'([^'\\]*(?:\\[^][^'\\]*)*)'|\(([^()\\]*(?:\\[^][^()\\]*)*)\)/y;
const escapedOrReference = /\\([!-/:-@[-`{-~])|&[\da-z#]+;/gi;
// Addresses as defined by https://spec.commonmark.org/0.31.2/#autolinks
const uriAutolink = /<([a-z][a-z\d+.-]{1,31}:[^\0- <>]*)>/iy;
const emailAutolink =
  /<([\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)*)>/iy;
const maximumParentheses = 32;

/** Reads `(destination "title")` at `position`. The destination is not yet known to be safe. */
export function parseLinkTail(
  text: string,
  position: number
): { target: LinkTarget; end: number } | null {
  if (text[position] !== '(') return null;
  const start = skip(optionalSpace, text, position + 1);
  const destination = parseDestination(text, start) ?? { value: '', end: start };
  const title = parseTitle(text, destination.end);
  const end = skip(optionalSpace, text, title.end);
  if (text[end] !== ')') return null;
  return { target: { href: normalizeUrl(destination.value), title: title.value }, end: end + 1 };
}

/** Reads `[label]: destination "title"`, which must fill its lines. */
export function parseDefinition(
  text: string,
  position: number
): { label: string; target: LinkTarget; end: number } | null {
  const name = parseLabel(text, position);
  if (!name?.label || text[name.end] !== ':') return null;
  const destination = parseDestination(text, skip(optionalSpace, text, name.end + 1));
  if (!destination) return null;
  const href = normalizeUrl(destination.value);
  if (!isAllowedUrl(href)) return null;
  const { label } = name;
  const title = parseTitle(text, destination.end);
  const titledEnd = skip(lineTail, text, title.end);
  if (titledEnd) return { label, target: { href, title: title.value }, end: titledEnd };
  const end = skip(lineTail, text, destination.end);
  return end ? { label, target: { href, title: '' }, end } : null;
}

/** Reads `[label]`. Labels match regardless of case and of the amount of whitespace. */
export function parseLabel(text: string, position: number): { label: string; end: number } | null {
  label.lastIndex = position;
  const match = label.exec(text);
  return match && { label: normalizeLabel(match[1]), end: label.lastIndex };
}

export function normalizeLabel(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase().toUpperCase();
}

/** Reads a title and the whitespace before it. Without a title, `end` stays at `position`. */
function parseTitle(text: string, position: number): { value: string; end: number } {
  const start = skip(optionalSpace, text, position);
  title.lastIndex = start;
  const match = start > position ? title.exec(text) : null;
  if (!match) return { value: '', end: position };
  return { value: unescape(match[1] ?? match[2] ?? match[3]), end: title.lastIndex };
}

/** Reads `<url>` or `<address>`. The destination is not yet known to be safe. */
export function parseAutolink(
  text: string,
  position: number
): { href: string; end: number } | null {
  for (const pattern of [emailAutolink, uriAutolink]) {
    pattern.lastIndex = position;
    const match = pattern.exec(text);
    if (match) {
      const url = pattern === emailAutolink ? `mailto:${match[1]}` : match[1];
      return { href: normalizeUrl(url), end: pattern.lastIndex };
    }
  }
  return null;
}

function parseDestination(text: string, position: number): { value: string; end: number } | null {
  if (text[position] === '<') {
    angleDestination.lastIndex = position;
    const match = angleDestination.exec(text);
    return match && { value: unescape(match[1]), end: angleDestination.lastIndex };
  }
  let depth = 0;
  let end = position;
  for (; end < text.length; end++) {
    const character = text[end];
    if (character <= ' ' || character === '\x7f') break;
    if (character === '\\' && text[end + 1] > ' ') end++;
    else if (character === '(' && ++depth > maximumParentheses) return null;
    else if (character === ')' && --depth < 0) break;
  }
  if (end === position || depth > 0) return null;
  return { value: unescape(text.slice(position, end)), end };
}

/** The end of the match at `position`, or 0 without one. */
function skip(pattern: RegExp, text: string, position: number): number {
  pattern.lastIndex = position;
  pattern.test(text);
  return pattern.lastIndex;
}

/** Decodes backslash escapes and character references. */
export function unescape(text: string): string {
  return text.replace(
    escapedOrReference,
    (match, character) => character ?? parseCharacterReference(match, 0)?.value ?? match
  );
}

/** The mail may only link to web and mail addresses. Relative links have no base in a message. */
export function isAllowedUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(url);
}

function normalizeUrl(url: string): string {
  return encodeURI(asciiHost(url).toWellFormed()).replace(/%25([\da-f]{2})/gi, '%$1');
}

/** Mail clients do not reliably open a host name that is not in its ASCII form. */
function asciiHost(url: string): string {
  if (!/[^\0-\x7f]/.test(url)) return url;
  return url.replace(
    /^(https?:\/\/(?:[^/?#@]*@)?|mailto:[^?@]*@)([^/?#:]+)/i,
    (all, prefix, host) =>
      /[^\0-\x7f]/.test(host) && URL.canParse(`http://${host}`)
        ? prefix + new URL(`http://${host}`).hostname
        : all
  );
}
