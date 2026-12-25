// A small document: what an answer, a digest and a method note are made of, written out as Markdown
// or as HTML. Every text in it may come from a post or a model, and is escaped here and nowhere else:
// HTML with the app's own escaping, Markdown so that a text can't become markup, a link or HTML.

import type { Direction } from '../../shared/textDirection.js';
import { escapeHtml } from '../pipeline/renderer.js';

/** A link goes to a post (http or https) or to a place in the document (`#…`). */
/** `dir` is that of a text a model wrote (#162); any other text finds its own side. */
export type Inline = string | { text: string; dir: Direction } | { href: string; text: string } | { bold: Text } | { italic: Text } | { code: string };
export type Text = string | Inline[];

/** The numbers of findings, each a link to where the document has it. */
export const referencesOf = (numbers: number[]): Inline[] => numbers.flatMap((n) => [' ', { href: `#finding-${n}`, text: `[${n}]` }]);

export type Block =
  /** `id` is for a place that a link of the document goes to: what GitHub calls the same heading in Markdown. */
  | { h: 1 | 2 | 3 | 4; text: string; id?: string; dir?: Direction }
  | { p: Text; quiet?: true; dir?: Direction }
  | { list: Text[]; numbered?: true; dirs?: Direction[] }
  /** A value that is a list is shown one item to a line. */
  | { facts: [label: string, value: string | string[]][] }
  /** Words of a post, or their translation. */
  | { quote: string };

const linkable = (href: string) => /^#|^https?:\/\//i.test(href);

/** With the direction marks closed that a line leaves open: one could turn round what stands after the text. */
function closed(line: string): string {
  const open: string[] = [];
  for (const [mark] of line.matchAll(/[\u202a-\u202e\u2066-\u2069]/g)) {
    if (/[\u2066-\u2068]/.test(mark)) open.push('\u2069');
    else if (/[\u202a\u202b\u202d\u202e]/.test(mark)) open.push('\u202c');
    else if (open.at(-1) === mark) open.pop();
  }
  return line + open.reverse().join('');
}

const lines = (text: string): string[] => text.split(/\r\n|[\r\n\u2028\u2029]/).map(closed);

/**
 * As text in Markdown, on one line: no character of it can begin markup, HTML or a link. `atStart`
 * says that it begins the line, where a space, a sign or a number would mean something too.
 */
function escapeMd(line: string, atStart = true): string {
  const escaped = line
    // Spaces at the start would make a code block.
    .replace(atStart ? /^\s+/ : /(?!)/, '')
    .replace(/[\\`*_{}[\]<>#|~&]/g, '\\$&')
    // What is linked without any markup: an address with a scheme, one with www and a mail address.
    .replace(/:(?=\/\/)/g, '\\:')
    .replace(/(www)\./gi, '$1\\.')
    .replace(/@(?=[\p{L}\p{N}_-]+\.)/gu, '\\@');
  // What would begin a list, a heading or a rule.
  return atStart ? escaped.replace(/^([-+=])/, '\\$1').replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2') : escaped;
}

/** A text that may have several lines, with the line breaks kept; `indent` is put before each further one. */
const mdText = (text: string, indent = '', atStart = true): string =>
  lines(text)
    .map((line, i) => escapeMd(line, atStart || i > 0))
    .join(`\\\n${indent}`)
    .replace(/\\\n(\s*\\\n)+/g, `\n\n${indent}`)
    .replace(/(\\\n\s*)+$/, '');

/** Without the characters that would end the address or mean something in it. */
const mdUrl = (href: string) => href.replace(/[\s()<>\\]/g, (c) => encodeURIComponent(c).replace('(', '%28').replace(')', '%29')).replace(/&/g, '\\&');

function mdInline(part: Inline, indent: string, atStart: boolean): string {
  if (typeof part === 'string') return mdText(part, indent, atStart);
  if ('dir' in part) return mdText(part.text, indent, atStart);
  if ('href' in part) return linkable(part.href) ? `[${mdText(part.text)}](${mdUrl(part.href)})` : mdText(part.text);
  if ('bold' in part) return `**${md(part.bold, indent)}**`;
  if ('italic' in part) return `*${md(part.italic, indent)}*`;
  return `\`${part.code.replace(/`/g, "'")}\``;
}

const md = (text: Text, indent = '', atStart = true): string =>
  typeof text === 'string' ? mdText(text, indent, atStart) : text.map((p, i) => mdInline(p, indent, atStart && i === 0)).join('');

function mdBlock(block: Block): string {
  if ('h' in block) return `${'#'.repeat(block.h)} ${lines(block.text).map((l) => escapeMd(l)).join(' ')}`;
  if ('p' in block) return md(block.p);
  if ('list' in block) {
    return block.list.map((item, i) => (block.numbered ? `${i + 1}. ${md(item, '   ')}` : `- ${md(item, '  ')}`)).join('\n');
  }
  if ('quote' in block) {
    const all = lines(block.quote).map((l) => escapeMd(l));
    return all.map((l, i) => `> ${l}${l && all[i + 1] ? '\\' : ''}`.trimEnd()).join('\n');
  }
  return block.facts
    .map(([label, value]) =>
      Array.isArray(value)
        ? `- ${mdText(label)}:\n${value.map((v) => `  - ${mdText(v, '    ')}`).join('\n')}`
        : `- ${mdText(label)}: ${mdText(value, '  ', false)}`,
    )
    .join('\n');
}

export const toMarkdown = (blocks: Block[]): string => `${blocks.map(mdBlock).join('\n\n')}\n`;

// ---------------------------------------------------------------- HTML

const htmlText = (text: string): string => lines(text).map(escapeHtml).join('<br />');

function htmlInline(part: Inline): string {
  if (typeof part === 'string') return htmlText(part);
  if ('dir' in part) return `<bdi dir="${part.dir}">${htmlText(part.text)}</bdi>`;
  if ('href' in part) return linkable(part.href) ? `<a href="${escapeHtml(part.href)}"><bdi>${htmlText(part.text)}</bdi></a>` : htmlText(part.text);
  if ('bold' in part) return `<strong>${html(part.bold)}</strong>`;
  if ('italic' in part) return `<em>${html(part.italic)}</em>`;
  return `<code>${escapeHtml(part.code)}</code>`;
}

const html = (text: Text): string => (typeof text === 'string' ? htmlText(text) : text.map(htmlInline).join(''));

function htmlBlock(block: Block): string {
  // Each text finds its own side: a Persian quote reads from the right in an English document.
  if ('h' in block) return `<h${block.h} dir="${block.dir ?? 'auto'}"${block.id ? ` id="${escapeHtml(block.id)}"` : ''}>${htmlText(block.text)}</h${block.h}>`;
  if ('p' in block) return `<p dir="${block.dir ?? 'auto'}"${block.quiet ? ' class="quiet"' : ''}>${html(block.p)}</p>`;
  if ('list' in block) {
    const tag = block.numbered ? 'ol' : 'ul';
    return `<${tag}>${block.list.map((item, i) => `<li dir="${block.dirs?.[i] ?? 'auto'}">${html(item)}</li>`).join('')}</${tag}>`;
  }
  if ('quote' in block) return `<blockquote dir="auto">${htmlText(block.quote)}</blockquote>`;
  return `<dl>${block.facts
    .map(([label, value]) => {
      const values = Array.isArray(value) ? `<ul>${value.map((v) => `<li dir="auto">${htmlText(v)}</li>`).join('')}</ul>` : htmlText(value);
      return `<dt>${escapeHtml(label)}</dt><dd dir="auto">${values}</dd>`;
    })
    .join('')}</dl>`;
}

export const toHtml = (blocks: Block[]): string => blocks.map(htmlBlock).join('\n');

/** Styles of what an export adds to a page, a digest's own among them; they hold no address of anything. */
export const EXPORT_STYLE = `
  body { overflow-wrap: anywhere; }
  dl { display: grid; grid-template-columns: minmax(0, 15em) minmax(0, 1fr); gap: 4px 16px; margin: 0 0 16px; }
  dt { font-weight: 600; }
  dd { margin: 0; }
  @media (max-width: 560px) { dl { display: block; } dt { margin-top: 8px; } }
  dd ul { margin: 2px 0; }
  .quiet { color: #6b6b74; font-size: .9em; }
  @media print { a { color: inherit; } h2, h3 { break-after: avoid; } blockquote { break-inside: avoid; } }`;

export function htmlPage(title: string, blocks: Block[]): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  body { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; line-height: 1.55; color: #17171a; background: #fff; }
  h1, h2, h3, h4 { line-height: 1.25; }
  blockquote { margin: 0 0 8px; padding-inline-start: 14px; border-inline-start: 2px solid #e4e1d8; white-space: pre-wrap; }${EXPORT_STYLE}
</style>
</head>
<body>
${toHtml(blocks)}
</body>
</html>
`;
}
