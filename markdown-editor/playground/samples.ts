export interface Sample {
  id: string;
  name: string;
  text: string;
}

const shortEmail = `Hi Maya,

Thanks for sending the draft. I read it **twice** and have *two* small changes:

- Move the budget table to the first page
- Link to [the March plan](https://example.com/plans/march) instead of attaching it

> Could you check the dates in section 3?

They are correct. I used \`2027-03-04\` everywhere, so nobody has to guess the month.

Can you send the final version by **Thursday**?

Sam
`;

const longReply = `Hi all,

Thanks for the detailed notes. I have answered each point below, in the order you raised them.

## Venue

We visited three places last week. **Harbour Hall** is the best fit: it holds 120 people, has step-free access from the street, and includes the projector in the price. The other two were cheaper, but neither had room for a separate lunch area. Their [floor plan and access guide](https://example.com/venues/harbour-hall/floor-plan-and-access-guide?floor=ground&view=accessible) shows where the doors are.

> Is there parking nearby?

There are 30 spaces behind the building and a public car park two streets away. *Please don't promise parking to everyone.* The spaces go to people who need them.

## Schedule

1. Doors open at 9:00
2. First talk at 9:30
3. Lunch at 12:15
   - Vegetarian and vegan by default
   - Tell Priya about allergies by **1 March**
4. Workshops from 13:30
5. Close at 17:00

> I'm worried the workshops are too short.
>
> > Last year they ran over by half an hour.
>
> Can we start them earlier?

We can, if lunch ends at 13:00. ~~I'll ask the caterer today.~~ The caterer has confirmed that works.

## Budget

| Item | Estimate | Confirmed |
| :--- | ---: | :---: |
| Venue | 2,400 | Yes |
| Lunch | 1,860 | Yes |
| Printing | 310 | No |

We are **190 under** the limit. Keep it as a reserve until the printer replies.

---

If anything here looks wrong, reply before Friday. After that I'll pay the deposit.

Regards,\\
Sam
`;

const everyElement = `# Heading one

## Heading two

### Heading three

#### Heading four

##### Heading five

###### Heading six

Setext heading
===

Second level
---

**Bold**, __bold__, *italic*, _italic_, ~~struck~~ and \`code\`. **Bold with *italic* inside** and *italic with **bold** inside*.

A [link](https://example.com/a), an autolink <https://example.com/b>, a [reference link][ref] and [mail](mailto:maya@example.com).

[ref]: https://example.com/reference

One line\\
broken with a backslash, and one  
broken with two spaces. Escapes: \\*not italic\\*.

- Dash
  - Nested
    - Nested again

* Star

+ Plus

5. Five
1. Six
1. Seven

3) Three
3) Four

> Quote
> on two lines
>
> > Nested quote

\`\`\`js
const answer = 6 * 7;
\`\`\`

    indented code

| Left | Centre | Right |
| :--- | :---: | ---: |
| a | **b** | \`c\` |
| d | [e](https://example.com/e) | f |

---

Last paragraph.
`;

const spacing =
  'First paragraph\n\nSecond paragraph\n\n# One\n\n## Two\n\n### Three\n\n- item\n  - nested\n\n' +
  '1. ordered\n\n> quoted\n>\n> again\n\n```\nfenced\n```\n\n    indented\n\n' +
  '| a | b |\n| - | - |\n| c | d |\n\nLast paragraph';

const hardWrapped = `Some mail programs break lines at about 72 characters. When you paste
that text here, every single newline becomes a line break in the email,
so the paragraph keeps the shape you see on this page.

An address needs that behaviour:

Harbour Hall
12 Quay Street
Port Example
`;

const blankLines =
  'One blank line follows.\n\nFive blank lines follow.\n\n\n\n\n\n' +
  'Two spaces end this line.  \nThis line starts after them.\n\n' +
  '\tA tab starts this line.\n\nTabs\tbetween\twords, and   three   spaces.\n\n   \n\n' +
  'The line above holds three spaces. Three newlines end this draft.\n\n\n';

const literal = `Everything here stays as you typed it.

<b>HTML tags</b>, <img src=x onerror="alert(1)"> and <script>alert(1)</script>

<div>
A block of HTML
</div>

![An image](https://example.com/photo.png)

[Script](javascript:alert(1)), [file](file:///private/example), [data](data:text/html,hi) and [relative](docs/page)

https://example.com and www.example.com are plain text.

- [ ] A task is an ordinary list item

A [missing reference][nowhere], an **unclosed bold, a lone ~tilde~ and an \`open backtick.

An entity such as &amp; shows as typed here. The email shows the character.

#hashtag

####### Seven signs

| a table | without its second row |

| Unsafe | cells |
| --- | --- |
| <img src=x onerror=alert(1)> | [x](javascript:alert(1)) |
`;

const languages = `# שלום

זו פסקה בעברית עם **טקסט מודגש** ו[קישור](https://example.com/he).

> ציטוט בעברית

- פריט ראשון
- פריט שני

This line is in English.

مرحبا، هذه فقرة *بالعربية*.

日本語の**太字**と中文的*斜体*。

Emoji: 👩‍👩‍👧‍👦 **🎉 party** 🇦🇺. Combining marks: e\u0301, **n\u0303**.
`;

export const samples: Sample[] = [
  { id: 'blank', name: 'Blank', text: '' },
  { id: 'short', name: 'Short email', text: shortEmail },
  { id: 'reply', name: 'Long reply', text: longReply },
  { id: 'elements', name: 'Every element', text: everyElement },
  { id: 'spacing', name: 'Spacing check', text: spacing },
  { id: 'wrapped', name: 'Hard-wrapped text', text: hardWrapped },
  { id: 'blank-lines', name: 'Blank lines and tabs', text: blankLines },
  { id: 'literal', name: 'Unsupported and unsafe syntax', text: literal },
  { id: 'languages', name: 'Languages and emoji', text: languages },
  {
    id: 'large',
    name: 'Large draft (150 KB)',
    text: `${everyElement}\n`.repeat(Math.ceil(150_000 / everyElement.length)),
  },
];
