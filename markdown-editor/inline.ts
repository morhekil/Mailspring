import { parseCharacterReference } from './entities.ts';
import { isAllowedUrl, normalizeLabel, parseAutolink, parseLabel, parseLinkTail } from './links.ts';
import type { References } from './links.ts';
import type { LeafKind, MarkdownElement } from './parser.ts';

type InlineElementKind = Extract<
  MarkdownElement['kind'],
  'strong' | 'emphasis' | 'strikethrough' | 'code' | 'link' | 'escape' | 'hardBreak'
>;

/** A node whose offsets refer to the text of one block, without the line prefixes around it. */
export interface InlineNode {
  kind: InlineElementKind | LeafKind;
  from: number;
  to: number;
  children?: InlineNode[];
  value?: string;
  form?: 'inline' | 'reference' | 'autolink';
  href?: string;
  title?: string;
}

interface Bracket {
  /** Index of the text node holding `[` or `![`. */
  node: number;
  image: boolean;
  delimiters: number;
  /** A label that holds another bracket cannot name a definition. */
  hasInnerBracket: boolean;
}

/**
 * One `*` or `_`, or two `~`. Two adjacent openers paired with two adjacent closers make strong
 * text.
 */
interface Delimiter {
  character: string;
  /** Index of the delimiter's own text node. */
  node: number;
  run: { length: number };
  opens: boolean;
  closes: boolean;
  /** Index of the matching closer. */
  closer?: number;
}

const plainText = /[^\n\\*_~[\]`<&!]+/y;
const delimiterRun = /\*+|_+|~+/y;
const escape = /\\[!-/:-@[-`{-~]/y;
const backtickRun = /`+/y;
const backtickRuns = /`+/g;
const whitespace = /\s/;
const punctuation = /[\p{P}\p{S}]/u;

/** Keeps recursion over the tree within the stack. Deeper delimiters stay text. */
const maximumDepth = 100;

export function parseInline(text: string, references: References): InlineNode[] {
  return new InlineParser(text, references).parse();
}

/** Keeps relative inline nodes from the last parse of one editor's draft. */
export class InlineParseCache {
  private previous = new Map<string, InlineNode[]>();
  private current = new Map<string, InlineNode[]>();

  begin() {
    [this.previous, this.current] = [this.current, this.previous];
    this.current.clear();
  }

  read(text: string, references: References): InlineNode[] {
    const nodes =
      this.current.get(text) ?? this.previous.get(text) ?? parseInline(text, references);
    this.current.set(text, nodes);
    return nodes;
  }
}

/** The end of `text.slice(from, to)` without its trailing spaces and tabs. */
export function trimSpace(text: string, from: number, to: number): number {
  while (to > from && (text[to - 1] === ' ' || text[to - 1] === '\t')) to--;
  return to;
}

class InlineParser {
  private text: string;
  private references: References;
  private position = 0;
  private nodes: InlineNode[] = [];
  private delimiters: Delimiter[] = [];
  private brackets: Bracket[] = [];
  private tildesOpen = false;
  private backticks: Map<number, number[]> | null = null;

  constructor(text: string, references: References) {
    this.text = text;
    this.references = references;
  }

  parse(): InlineNode[] {
    const contentEnd = trimSpace(this.text, 0, this.text.length);
    while (this.position < contentEnd) this.parseNext(contentEnd);
    const nodes = nest(this.nodes, this.delimiters);
    if (contentEnd < this.text.length) {
      nodes.push({ kind: 'space', from: contentEnd, to: this.text.length });
    }
    return nodes;
  }

  private parseNext(contentEnd: number) {
    switch (this.text[this.position]) {
      case '\n':
        return this.parseLineEnd();
      case '\\':
        return this.parseEscape();
      case '*':
      case '_':
      case '~':
        return this.parseDelimiterRun();
      case '`':
        return this.parseCode();
      case '<':
        return this.parseAutolink();
      case '&':
        return this.parseCharacterReference();
      case '!':
        if (this.text[this.position + 1] === '[') return this.openBracket(2);
        return this.push('text', this.position + 1);
      case '[':
        return this.openBracket(1);
      case ']':
        return this.closeBracket();
      default:
        return this.push('text', Math.min(this.matchEnd(plainText), contentEnd));
    }
  }

  private matchEnd(pattern: RegExp): number {
    pattern.lastIndex = this.position;
    return pattern.test(this.text) ? pattern.lastIndex : this.position;
  }

  private push(kind: LeafKind, to: number) {
    this.nodes.push({ kind, from: this.position, to });
    this.position = to;
  }

  private pushLiteral(end: number) {
    for (const line of this.text.slice(this.position, end).split(/(\n)/)) {
      if (line === '\n') this.parseLineEnd();
      else if (line) this.push('text', this.position + line.length);
    }
  }

  private parseLineEnd() {
    const end = this.position;
    const last = this.nodes[this.nodes.length - 1];
    let from = end;
    while (last?.kind === 'text' && from > last.from && this.text[from - 1] === ' ') from--;
    if (from < end) {
      last.to = from;
      if (last.from === last.to) this.nodes.pop();
      this.position = from;
    }
    if (end - from >= 2) return this.pushHardBreak('space', end);
    if (from < end) this.push('space', end);
    this.push('softBreak', end + 1);
  }

  private pushHardBreak(kind: 'space' | 'marker', lineEnd: number) {
    const from = this.position;
    const to = lineEnd + 1;
    const children: InlineNode[] = [
      { kind, from, to: lineEnd },
      { kind: 'newline', from: lineEnd, to },
    ];
    this.nodes.push({ kind: 'hardBreak', from, to, children });
    this.position = to;
  }

  private parseEscape() {
    const from = this.position;
    if (this.text[from + 1] === '\n') return this.pushHardBreak('marker', from + 1);
    const to = this.matchEnd(escape);
    if (to === from) return this.push('text', from + 1);
    const children: InlineNode[] = [
      { kind: 'marker', from, to: from + 1 },
      { kind: 'text', from: from + 1, to },
    ];
    this.nodes.push({ kind: 'escape', from, to, children });
    this.position = to;
  }

  private parseCode() {
    const from = this.position;
    const openerEnd = this.matchEnd(backtickRun);
    const width = openerEnd - from;
    const closers = this.backticksByWidth().get(width) ?? [];
    while (closers[closers.length - 1] < openerEnd) closers.pop();
    const closer = closers.pop();
    if (closer === undefined) return this.push('text', openerEnd);

    const content = this.text.slice(openerEnd, closer);
    // The padding lets code start or end with a backtick. The mail drops it.
    const padding = /^[ \n][^]*[ \n]$/.test(content) && /[^ \n]/.test(content) ? 1 : 0;
    const contentFrom = openerEnd + padding;
    const contentTo = closer - padding;
    const children: InlineNode[] = [
      { kind: 'marker', from, to: contentFrom },
      { kind: 'text', from: contentFrom, to: contentTo },
      { kind: 'marker', from: contentTo, to: closer + width },
    ];
    this.nodes.push({ kind: 'code', from, to: closer + width, children });
    this.position = closer + width;
  }

  /** Backtick runs by width, last first, so finding closers takes linear time overall. */
  private backticksByWidth(): Map<number, number[]> {
    if (!this.backticks) {
      this.backticks = new Map();
      for (const { index, 0: run } of [...this.text.matchAll(backtickRuns)].reverse()) {
        const runs = this.backticks.get(run.length);
        if (runs) runs.push(index);
        else this.backticks.set(run.length, [index]);
      }
    }
    return this.backticks;
  }

  private parseCharacterReference() {
    const from = this.position;
    const reference = parseCharacterReference(this.text, from);
    this.push('text', reference?.end ?? from + 1);
    if (reference) this.nodes[this.nodes.length - 1].value = reference.value;
  }

  private parseAutolink() {
    const from = this.position;
    const link = parseAutolink(this.text, from);
    if (!link) return this.push('text', from + 1);
    if (!isAllowedUrl(link.href)) return this.push('text', link.end);
    const children: InlineNode[] = [
      { kind: 'marker', from, to: from + 1 },
      { kind: 'text', from: from + 1, to: link.end - 1 },
      { kind: 'marker', from: link.end - 1, to: link.end },
    ];
    this.nodes.push({
      kind: 'link',
      from,
      to: link.end,
      form: 'autolink',
      href: link.href,
      title: '',
      children,
    });
    this.position = link.end;
    this.forbidEnclosingLink();
  }

  private openBracket(width: 1 | 2) {
    const node = this.nodes.length;
    const outer = this.brackets[this.brackets.length - 1];
    if (outer) outer.hasInnerBracket = true;
    this.brackets.push({
      node,
      image: width === 2,
      delimiters: this.delimiters.length,
      hasInnerBracket: false,
    });
    this.push('text', this.position + width);
  }

  private closeBracket() {
    const opener = this.brackets.pop();
    const tail = opener && this.parseTail(opener);
    if (!tail) return this.push('text', this.position + 1);

    const { from } = this.nodes[opener.node];
    const label = this.nodes.splice(opener.node).slice(1);
    const delimiters = this.delimiters.splice(opener.delimiters);
    if (opener.image || !isAllowedUrl(tail.target.href)) {
      this.position = from;
      return this.pushLiteral(tail.end);
    }
    for (const delimiter of delimiters) delimiter.node -= opener.node + 1;
    this.nodes.push({
      kind: 'link',
      from,
      to: tail.end,
      form: tail.form,
      href: tail.target.href,
      title: tail.target.title,
      children: [
        { kind: 'marker', from, to: from + 1 },
        ...nest(label, delimiters),
        { kind: 'marker', from: this.position, to: tail.end },
      ],
    });
    this.position = tail.end;
    this.forbidEnclosingLink();
  }

  /** Finds the target of the label that ends at the current `]`. */
  private parseTail({ node, hasInnerBracket }: Bracket) {
    const inline = parseLinkTail(this.text, this.position + 1);
    if (inline) return { form: 'inline' as const, ...inline };
    const explicit = parseLabel(this.text, this.position + 1);
    const ownText = this.text.slice(this.nodes[node].to, this.position);
    const label = explicit?.label || (hasInnerBracket ? '' : normalizeLabel(ownText));
    const target = this.references.resolve(label);
    return (
      target && { form: 'reference' as const, target, end: explicit?.end ?? this.position + 1 }
    );
  }

  /** A link cannot contain another link, so the brackets still open stay text. */
  private forbidEnclosingLink() {
    this.brackets = [];
  }

  private parseDelimiterRun() {
    const character = this.text[this.position];
    const end = this.matchEnd(delimiterRun);
    const { opens, closes } = this.flanking(this.position, end);
    const width = character === '~' ? 2 : 1;
    const run = { length: end - this.position };
    const spare = run.length % width;
    // The odd tilde stays outside the struck text.
    const spareLast = closes && (!opens || this.tildesOpen);
    this.tildesOpen ||= character === '~' && run.length > 1 && opens;
    if (spare && !spareLast) this.push('text', this.position + spare);
    while (this.position + width <= end) {
      this.delimiters.push({ character, node: this.nodes.length, run, opens, closes });
      this.push('text', this.position + width);
    }
    if (this.position < end) this.push('text', end);
  }

  /** https://spec.commonmark.org/0.31.2/#left-flanking-delimiter-run */
  private flanking(from: number, to: number): { opens: boolean; closes: boolean } {
    const before = characterBefore(this.text, from);
    const after = characterAfter(this.text, to);
    const spaceBefore = whitespace.test(before);
    const spaceAfter = whitespace.test(after);
    const punctuationBefore = punctuation.test(before);
    const punctuationAfter = punctuation.test(after);
    const left = !spaceAfter && (!punctuationAfter || spaceBefore || punctuationBefore);
    const right = !spaceBefore && (!punctuationBefore || spaceAfter || punctuationAfter);
    if (this.text[from] !== '_') return { opens: left, closes: right };
    return {
      opens: left && (!right || punctuationBefore),
      closes: right && (!left || punctuationAfter),
    };
  }
}

function characterBefore(text: string, position: number): string {
  const pair = text.slice(Math.max(0, position - 2), position);
  return pair.length === 2 && pair.codePointAt(0)! > 0xffff ? pair : pair.slice(-1) || ' ';
}

function characterAfter(text: string, position: number): string {
  return position < text.length ? String.fromCodePoint(text.codePointAt(position)!) : ' ';
}

/**
 * Matches each closer with the nearest opener that can pair with it. Openers between the two are
 * dropped, so pairs never cross. `searched` keeps a failed search from being repeated, which
 * bounds the work on long runs of unmatched delimiters.
 */
function pair(delimiters: Delimiter[]) {
  const openers: number[] = [];
  const searched = new Map<string, number>();
  let runStart = 0;
  delimiters.forEach((closer, index) => {
    if (closer.run !== delimiters[runStart].run) runStart = index;
    if (closer.closes) {
      const search = `${closer.character}${closer.opens}${closer.run.length % 3}`;
      const floor = searched.get(search) ?? 0;
      for (let top = openers.length - 1; top >= 0 && openers[top] >= floor; top--) {
        const opener = delimiters[openers[top]];
        if (openers[top] < runStart && canPair(opener, closer)) {
          opener.closer = index;
          openers.length = top;
          return;
        }
      }
      searched.set(search, runStart);
    }
    if (closer.opens) openers.push(index);
  });
}

/** Rules 9 and 10 of https://spec.commonmark.org/0.31.2/#emphasis-and-strong-emphasis */
function canPair(opener: Delimiter, closer: Delimiter): boolean {
  if (opener.character !== closer.character) return false;
  if (opener.character === '~' || (!opener.closes && !closer.opens)) return true;
  const [a, b] = [opener.run.length, closer.run.length];
  return (a + b) % 3 !== 0 || (a % 3 === 0 && b % 3 === 0);
}

function nest(nodes: InlineNode[], delimiters: Delimiter[]): InlineNode[] {
  if (!delimiters.length) return joinText(nodes);
  pair(delimiters);
  const opened = new Map<number, { kind: InlineElementKind; closer: number }>();
  const closed = new Set<number>();
  const absorbed = new Set<number>();
  for (let index = delimiters.length - 1; index >= 0; index--) {
    const opener = delimiters[index];
    if (opener.closer === undefined) continue;
    const closer = delimiters[opener.closer];
    const outer = delimiters[index - 1];
    if (opener.character === '~') {
      opened.set(opener.node, { kind: 'strikethrough', closer: closer.node });
    } else if (
      outer?.run === opener.run &&
      outer.closer === opener.closer + 1 &&
      delimiters[outer.closer].run === closer.run
    ) {
      nodes[outer.node].to = nodes[opener.node].to;
      nodes[closer.node].to++;
      absorbed.add(opener.node).add(closer.node + 1);
      opened.set(outer.node, { kind: 'strong', closer: closer.node });
      index--;
    } else {
      opened.set(opener.node, { kind: 'emphasis', closer: closer.node });
    }
    closed.add(closer.node);
  }

  const root: InlineNode[] = [];
  const open: { kind: InlineElementKind; children: InlineNode[] }[] = [];
  let siblings = root;
  nodes.forEach((node, index) => {
    if (absorbed.has(index)) return;
    const opener = opened.get(index);
    if (opener && open.length === maximumDepth) {
      closed.delete(opener.closer);
      append(siblings, node);
    } else if (opener) {
      node.kind = 'marker';
      siblings = [node];
      open.push({ kind: opener.kind, children: siblings });
    } else if (closed.has(index)) {
      const element = open.pop()!;
      node.kind = 'marker';
      element.children.push(node);
      siblings = open.length ? open[open.length - 1].children : root;
      siblings.push({ ...element, from: element.children[0].from, to: node.to });
    } else {
      append(siblings, node);
    }
  });
  return root;
}

function joinText(nodes: InlineNode[]): InlineNode[] {
  const joined: InlineNode[] = [];
  for (const node of nodes) append(joined, node);
  return joined;
}

function append(nodes: InlineNode[], node: InlineNode) {
  const last = nodes[nodes.length - 1];
  if (isPlain(last) && isPlain(node)) last.to = node.to;
  else nodes.push(node);
}

function isPlain(node: InlineNode | undefined): boolean {
  return node?.kind === 'text' && node.value === undefined;
}
