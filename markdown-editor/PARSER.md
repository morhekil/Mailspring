# Parser and email renderer

```ts
import { parse } from './parser.ts';
import { renderEmail } from './email.ts';

const document = parse('Hello **Ana**');
document.source; // the exact input
renderEmail(document); // '<p style="margin:0">Hello <strong>Ana</strong></p>\n'
```

`parse` accepts any string. Unfinished or unsupported syntax becomes text. `renderEmail` returns the
HTML the writer authored, or an empty string for an empty draft. The host adds its wrapper, signature
and quoted message. The standalone playground and Mailspring's Markdown composer share both
functions. They run in Node and in the browser, without a DOM.

## The tree

Every node has a `kind` and a half-open UTF-16 range, `from` and `to`. The children of an element
cover its range in order, without gaps or overlaps. Joining the leaves therefore gives the source,
including CRLF line endings, tabs and trailing spaces. The types are in [parser.ts](parser.ts).

| Leaf | Source it covers | In the mail |
|---|---|---|
| `text` | Content. `value` holds the decoded character of an entity, or the spaces left of a split tab | Yes |
| `softBreak` | A line ending in a paragraph or heading | `<br>` |
| `newline` | Any other line ending | In code only |
| `space` | Trailing spaces and table cell padding | No |
| `indent` | Structural spaces before content, such as those after `-` or `>` | No |
| `blank` | A blank line after its prefixes | No |
| `marker` | Syntax of the parent element. It can include a line ending, as an opening fence does | No |
| `quoteMarker` | One `>` | No |
| `listMarker` | `-`, `*`, `+`, `3.` or `3)` | Drawn by the list |

When you walk the tree:

- Line prefixes stay where they occur. In `> **a⏎> b**` the second `quoteMarker` is inside `strong`.
- A block ends before its last line ending. Two blocks keep that line ending, so a cursor on
  their last empty line stays inside them: an unclosed fence and a quote whose last line is only `>`.
- An empty table cell is an element of zero length. No leaf is empty.

## Dialect

The dialect follows [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/) with tables and
`~~strikethrough~~`. These parts differ from CommonMark:

- Each line ending in a paragraph is a line break in the mail.
- A line is only in the quotes whose `>` it has. In CommonMark, text directly below a quoted paragraph
  continues it even without the `>`. Here `> > a⏎> b⏎c` puts `b` in one quote and `c` in none.
- A line is in a list item only if it is indented to the item's text. In CommonMark, text directly below
  an item continues it even without that. Here `- a⏎b` puts `b` below the list, and `- a⏎  b` in the
  item. The same goes for a list in a quote. Below `10. a` a line needs four spaces.
- A nonempty marker with the next displayed ordinal and the same delimiter can interrupt the
  paragraph immediately following an ordered list at the same nesting level. The marker starts a
  separate list, so the paragraph stays between the lists. A blank line before that paragraph clears
  the numbering context.
- Links open `http`, `https` and `mailto` addresses. Any other link, and every image, stays exactly
  as typed.
- Raw HTML is text.
- Entities use the HTML 4 names, `&apos;` and numbers. Other names are text.
- Only text in angle brackets becomes a link on its own. `https://example.com` does not.
- `- [ ]` starts an ordinary list item.

## Limits

These limits keep pasted text from freezing the editor or filling the mail:

- 99 nested quotes, or 50 nested lists, and 100 nested levels of bold, italic and strikethrough.
  Deeper markers are text.
- 100,000 empty cells added to short table rows. The table ends at the row that exceeds it.
- 100,000 characters of repeated link targets, or the length of the draft if that is greater.
  Later reference links are text.

`parse` reads the whole draft each time. On an Apple silicon Mac with Node 26, a 150 KB draft
packed with every element took about 10 ms (median of 100 runs), and 150 KB of plain paragraphs
took 0.5 ms.

## Differences from the historical Mailspring renderer

`tests/comparison.test.ts` compares the shared renderer's email output with the output of
Mailspring's former renderer at commit `e5975261c`.
[The fixture](tests/fixtures/current-renderer.json) preserves that baseline.
[The comparison corpus](tests/corpus.ts) records the intentional differences and their exact output.

- Single line endings become `<br>`. This is decision D1 in the plan.
- Blocks have no margins. Each blank line is an empty line (`<div><br></div>`) instead, so all of them
  have the same height. A draft that ends in a line ending sends an empty line at the end. An unclosed
  code block has that line inside it. A link definition leaves the email with one blank line above it.
- Images and blocked links stay as typed, including any formatting in the label. The former renderer sends an image with an absolute
  address as `!` and a link.
- Links never nest, and a link without a destination is text.
- An address in angle brackets shows as typed, without decoding `%C3%A9`.
- Entity names outside HTML 4 stay literal.
- Inline code drops the indentation of its continuation lines.
- A heading, list, quote or fence marker wins over a table header on the same line.
- The line after a link definition continues that paragraph. An indented line or a lone `*` there is
  text.
- A line with fewer `>` than the quoted text above it is in fewer quotes. The former renderer keeps
  it in the deeper quote. It also keeps text without indentation in the list item above.
- A no-break space (Option+Space on a Mac) between `[label]:` and the address makes the definition
  text. So does a backslash and a tab after the address.
- Two blank lines after an empty list item do not split the list.
- Two differences do not show: spaces on the last line of an unclosed fence are kept, and empty code
  in a list item starts on a new line of HTML.

Keep the historical fixture and its inputs fixed. Add new cases to the [email tests](tests/email.test.ts).

## Files

| File | Responsibility |
|---|---|
| `parser.ts` | Public types and `parse` |
| `block-parser.ts` | Lines to blocks, structural leaves and definitions |
| `blocks.ts`, `tables.ts` | Block data and table rows |
| `inline.ts` | Emphasis, code, links and breaks in the text of one block |
| `links.ts`, `entities.ts` | Destinations, titles, definitions and character references |
| `tree-builder.ts` | Blocks, leaves and inline nodes joined into the published tree |
| `email.ts` | Email HTML with inline styles |
