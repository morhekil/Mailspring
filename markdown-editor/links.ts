import { parseCharacterReference } from './entities.ts';

export interface LinkTarget {
  href: string;
  title: string;
}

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
  let end = skip(optionalSpace, text, destination.end);
  let value = '';
  if (end > destination.end) {
    title.lastIndex = end;
    const match = title.exec(text);
    if (match) {
      value = unescape(match[1] ?? match[2] ?? match[3]);
      end = skip(optionalSpace, text, title.lastIndex);
    }
  }
  if (text[end] !== ')') return null;
  return { target: { href: normalizeUrl(destination.value), title: value }, end: end + 1 };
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
  return url.replace(
    /^(https?:\/\/(?:[^/?#@]*@)?|mailto:[^?@]*@)([^/?#:]+)/i,
    (all, prefix, host) =>
      /[^\0-\x7f]/.test(host) && URL.canParse(`http://${host}`)
        ? prefix + new URL(`http://${host}`).hostname
        : all
  );
}
