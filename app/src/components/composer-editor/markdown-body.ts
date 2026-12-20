const MarkdownIt = require('markdown-it');

const parser = new MarkdownIt({ html: false }).disable('image');
parser.validateLink = (url: string) => /^(https?:\/\/|mailto:)/i.test(url);

export function renderMarkdown(source: string): string {
  return parser.render(source);
}
