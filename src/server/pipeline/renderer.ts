import { countWords } from '../../shared/words.js';
import { isRightToLeft, rtlLanguageOf } from './direction.js';
import { modelTextDirection, type Direction } from '../../shared/textDirection.js';
import type { DigestBlock, DigestDoc, DigestMeta } from '../../shared/types.js';
import { modelName, priceWords } from '../../shared/subscription.js';
import { isWebUrl } from '../util.js';

/**
 * Stage 5: render the typed digest into a standalone, printable HTML document.
 * Everything the model produced is treated as untrusted text: it is escaped first and
 * only then decorated with a small, safe inline syntax (**bold**, *italic*, `code`,
 * [label](https://…)). Links are restricted to http(s).
 */

export interface SourceInfo {
  url: string;
  channel: string;
  username: string | null;
  date: number;
  views: number;
  text: string;
}

export interface RenderInput {
  doc: DigestDoc;
  meta: DigestMeta;
  sources: Map<string, SourceInfo>;
  /** The language the digest was asked for, where it is known. */
  language?: string;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!isWebUrl(trimmed)) return null;
  return trimmed;
}

export function shortenUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname === '/' ? '' : u.pathname;
    const label = `${u.hostname.replace(/^www\./, '')}${path}`;
    return label.length > 48 ? `${label.slice(0, 47)}…` : label;
  } catch {
    return url.slice(0, 48);
  }
}

/** Escape, then apply the tiny inline syntax the writer model is allowed to use. */
export function inline(raw: string): string {
  const links: { label: string; url: string }[] = [];
  let text = raw.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (match, label: string, url: string) => {
    const safe = safeUrl(url);
    if (!safe) return match;
    links.push({ label, url: safe });
    return `\u0000L${links.length - 1}\u0000`;
  });

  text = escapeHtml(text);

  text = text.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_m, pre: string, url: string) => {
    const href = url.replace(/&amp;/g, '&');
    return `${pre}<a href="${href}" target="_blank" rel="noopener noreferrer">${shortenUrl(href)}</a>`;
  });
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  text = text.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  text = text.replace(/\n/g, '<br />');

  text = text.replace(/\u0000L(\d+)\u0000/g, (_m, index: string) => {
    const link = links[Number(index)];
    if (!link) return '';
    return `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)}</a>`;
  });
  return text;
}

function slug(text: string, index: number): string {
  const base = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return base || `section-${index + 1}`;
}

function formatDate(unix: number): string {
  if (!unix) return '';
  return new Date(unix * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

/** As the digests that are stored show it, five decimals under a cent; the pages say "under $0.01". */
function formatMoney(value: number): string {
  if (!value) return '$0.00';
  return value < 0.01 ? `$${value.toFixed(5)}` : `$${value.toFixed(2)}`;
}

/** Words of a post, or their translation: shown as they are, with no inline syntax that would change them. */
const plain = (text: string): string => escapeHtml(text).replace(/\n/g, '<br />');

/** The words and labels of the table of findings: the translation, with the original one tap away. */
function checkedQuote(block: Extract<DigestBlock, { type: 'quote' }>, directionOf: (translation: string) => Direction): string {
  const originalIn = `Original${block.language ? ` in ${escapeHtml(block.language)}` : ''}`;
  const quote = `<blockquote dir="${block.original === undefined ? 'auto' : directionOf(block.text)}">${plain(block.text)}</blockquote>`;
  if (block.original !== undefined) {
    return `<p class="quote-label">Translation</p>${quote}<details><summary>${originalIn}</summary><p class="original" dir="auto">${plain(block.original)}</p></details>`;
  }
  return `${block.language ? `<p class="quote-label">${originalIn}</p>` : ''}${quote}`;
}

const CHECKED_QUOTE_STYLE = `
  .quote-label { font-family: var(--sans); font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin: 0 0 4px; }
  figure.quote details { margin: 0 0 8px; }
  figure.quote summary { font-family: var(--sans); font-size: 12.5px; color: var(--muted); cursor: pointer; }
  figure.quote .original { margin: 6px 0 0; font-size: 17px; overflow-wrap: anywhere; }
  figure.quote blockquote { overflow-wrap: anywhere; }
  @media print { figure.quote details::details-content { content-visibility: visible; } }`;

/** The attribute a model's text needs; none where the page's own direction is right. */
const dirAttribute = (direction: Direction, rtl: boolean): string => (direction === (rtl ? 'rtl' : 'ltr') ? '' : ` dir="${direction}"`);

function blockHtml(block: DigestBlock, sources: Map<string, SourceInfo>, used: Set<string>, rtl: boolean, directionOf: (text: string) => Direction): string {
  const dirOf = (text: string) => dirAttribute(directionOf(text), rtl);
  switch (block.type) {
    case 'paragraph':
      return `<p${dirOf(block.text)}>${inline(block.text)}</p>`;
    case 'bullets':
      return `<ul>${block.items.map((item) => `<li${dirOf(item)}>${inline(item)}</li>`).join('')}</ul>`;
    case 'numbered':
      return `<ol>${block.items.map((item) => `<li${dirOf(item)}>${inline(item)}</li>`).join('')}</ol>`;
    case 'callout':
      return `<aside class="callout">${block.title ? `<p class="callout-title"${dirOf(block.title)}>${inline(block.title)}</p>` : ''}<p${dirOf(block.text)}>${inline(block.text)}</p></aside>`;
    case 'quote': {
      const source = block.postId ? sources.get(block.postId) : undefined;
      if (block.postId) used.add(block.postId);
      // A name in the other direction would pull the date into its own, so it is set apart.
      const channel = source && (block.start !== undefined || isRightToLeft(source.channel) ? `<bdi>${escapeHtml(source.channel)}</bdi>` : escapeHtml(source.channel));
      const attribution = source
        ? `<cite><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${channel}</a> · ${rtl ? `<span dir="ltr">${formatDate(source.date)}</span>` : formatDate(source.date)}</cite>`
        : '<cite>Channel post</cite>';
      // A quote from before 0.6.0 is shown as it always was.
      if (block.start === undefined) return `<figure class="quote"><blockquote>${inline(block.text)}</blockquote>${attribution}</figure>`;
      return `<figure class="quote">${checkedQuote(block, directionOf)}${attribution}</figure>`;
    }
  }
}

/** A channel's name in a list beside its date. */
const channelName = (name: string): string => (isRightToLeft(name) ? `<bdi>${escapeHtml(name)}</bdi>` : escapeHtml(name));

/** For a page that runs from the right: the lists and the rules along the left move over. */
const RTL_STYLE = `
  ul, ol, ol.notable, ol.sources { padding-left: 0; padding-right: 22px; }
  .themes, nav.toc ol { padding-right: 0; }
  .summary { border-left: 1px solid var(--rule); border-right: 3px solid var(--accent); }
  figure.quote { border-left: 0; border-right: 2px solid var(--rule); padding: 4px 22px 4px 0; }`;

export function renderDigestHtml(input: RenderInput): string {
  const { doc, meta, sources } = input;
  const used = new Set<string>();

  const language = rtlLanguageOf([doc.title, doc.subtitle, doc.summary, ...doc.sections.map((s) => s.heading)].join(' '));
  // Labels, dates and counts are English: in a page that runs from the right they stay left to right.
  const ltr = language ? ' dir="ltr"' : '';
  const ownDirection = (html: string): string => (language ? `<bdi>${html}</bdi>` : html);

  const directionOf = (text: string) => modelTextDirection(text, input.language);
  const dirOf = (text: string) => dirAttribute(directionOf(text), language !== null);

  const sectionsHtml = doc.sections
    .map((section, i) => {
      const id = slug(section.id || section.heading, i);
      const blocks = section.blocks.map((b) => blockHtml(b, sources, used, language !== null, directionOf)).join('\n');
      return `<section id="${escapeHtml(id)}">\n<h2${dirOf(section.heading)}>${inline(section.heading)}</h2>\n${blocks}\n</section>`;
    })
    .join('\n');

  const toc = doc.sections
    .map((section, i) => {
      const id = slug(section.id || section.heading, i);
      return `<li${dirOf(section.heading)}><a href="#${escapeHtml(id)}">${inline(section.heading)}</a></li>`;
    })
    .join('');

  // Only a digest with a checked quote gets their styles: any other renders as it always did.
  const hasChecked = doc.sections.some((s) => s.blocks.some((b) => b.type === 'quote' && b.start !== undefined));

  for (const n of doc.notable) used.add(n.postId);

  const notableHtml = doc.notable.length
    ? `<section id="notable">\n<h2>Worth opening</h2>\n<ol class="notable">${doc.notable
        .map((n) => {
          const source = sources.get(n.postId);
          if (!source) return '';
          return `<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${channelName(source.channel)}</a>
            <span class="why"${dirOf(n.why)}>${inline(n.why)}</span>
            <span class="meta"${ltr}>${formatDate(source.date)}${source.views ? ` · ${source.views.toLocaleString('en-US')} views` : ''}</span></li>`;
        })
        .join('')}</ol>\n</section>`
    : '';

  const sourceList = [...used]
    .map((key) => ({ key, source: sources.get(key) }))
    .filter((x): x is { key: string; source: SourceInfo } => x.source !== undefined)
    .sort((a, b) => b.source.date - a.source.date);

  const sourcesHtml = sourceList.length
    ? `<section id="sources">\n<h2>Sources</h2>\n<ol class="sources">${sourceList
        .map(({ source }) => {
          const excerpt = source.text.replace(/\s+/g, ' ').slice(0, 220);
          return `<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${channelName(source.channel)}</a>
            <span class="meta"${ltr}>${formatDate(source.date)}${source.views ? ` · ${source.views.toLocaleString('en-US')} views` : ''}</span>
            <p class="excerpt"${language || isRightToLeft(excerpt) ? ' dir="auto"' : ''}>${escapeHtml(excerpt)}${source.text.length > 220 ? '…' : ''}</p></li>`;
        })
        .join('')}</ol>\n</section>`
    : '';

  const themes = doc.themes.length
    ? `<ul class="themes">${doc.themes.map((t) => `<li${dirOf(t)}>${inline(t)}</li>`).join('')}</ul>`
    : '';

  const models = [meta.models.writer, meta.models.filter, meta.models.reader, meta.models.jev].filter((id) => !!id).map((id) => modelName(id!)).join(' · ');

  return `<!doctype html>
<html lang="${language ?? 'en'}"${language ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(doc.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&display=swap" rel="stylesheet" />
<style>
  :root {
    --paper: #fbfaf7;
    --ink: #17171a;
    --muted: #6b6b74;
    --rule: #e4e1d8;
    --accent: #b4432b;
    --accent-soft: #f6e9e4;
    --sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    --serif: 'Newsreader', 'Iowan Old Style', Georgia, 'Times New Roman', serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--serif);
    font-size: 18px;
    line-height: 1.62;
    -webkit-font-smoothing: antialiased;
  }
  .page { max-width: 780px; margin: 0 auto; padding: 64px 28px 96px; }
  header.masthead { border-bottom: 1px solid var(--rule); padding-bottom: 28px; margin-bottom: 36px; }
  .kicker {
    font-family: var(--sans); font-size: 12px; letter-spacing: .14em; text-transform: uppercase;
    color: var(--accent); font-weight: 600; margin: 0 0 14px;
  }
  h1 { font-size: clamp(32px, 5vw, 46px); line-height: 1.12; font-weight: 600; margin: 0 0 12px; letter-spacing: -0.01em; }
  .subtitle { font-size: 20px; color: var(--muted); margin: 0 0 22px; font-style: italic; }
  .dateline { font-family: var(--sans); font-size: 13px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 6px 18px; }
  .dateline span { white-space: nowrap; }
  .summary {
    background: #fff; border: 1px solid var(--rule); border-left: 3px solid var(--accent);
    padding: 20px 24px; border-radius: 4px; margin: 0 0 28px; font-size: 19px;
  }
  .summary p { margin: 0; }
  .themes { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; padding: 0; margin: 0 0 32px; }
  .themes li {
    font-family: var(--sans); font-size: 12.5px; font-weight: 500; color: var(--muted);
    border: 1px solid var(--rule); border-radius: 999px; padding: 5px 12px; background: #fff;
  }
  nav.toc { font-family: var(--sans); font-size: 13.5px; border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule); padding: 16px 0; margin: 0 0 40px; }
  nav.toc ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 22px; }
  nav.toc a { color: var(--muted); text-decoration: none; }
  nav.toc a:hover { color: var(--accent); }
  h2 { font-size: 25px; font-weight: 600; margin: 44px 0 14px; letter-spacing: -0.005em; scroll-margin-top: 24px; }
  section { scroll-margin-top: 24px; }
  p { margin: 0 0 16px; }
  ul, ol { margin: 0 0 18px; padding-left: 22px; }
  li { margin-bottom: 8px; }
  a { color: var(--accent); text-underline-offset: 2px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88em; background: #f1eee6; padding: 1px 5px; border-radius: 3px; }
  figure.quote { margin: 22px 0; padding: 4px 0 4px 22px; border-left: 2px solid var(--rule); }
  figure.quote blockquote { margin: 0 0 8px; font-style: italic; font-size: 19px; }
  figure.quote cite { font-family: var(--sans); font-size: 12.5px; font-style: normal; color: var(--muted); }
  figure.quote cite a { color: var(--muted); }
  aside.callout { background: var(--accent-soft); border-radius: 4px; padding: 16px 20px; margin: 22px 0; }
  aside.callout p { margin: 0; font-size: 17px; }
  aside.callout .callout-title { font-family: var(--sans); font-size: 11.5px; letter-spacing: .12em; text-transform: uppercase; font-weight: 600; color: var(--accent); margin-bottom: 6px; }
  ol.notable, ol.sources { font-family: var(--sans); font-size: 14px; padding-left: 20px; }
  ol.notable li, ol.sources li { margin-bottom: 14px; }
  .why { display: block; color: var(--ink); font-family: var(--serif); font-size: 17px; margin: 2px 0; }
  .meta { color: var(--muted); font-size: 12.5px; }
  .excerpt { color: var(--muted); font-family: var(--serif); font-size: 15.5px; margin: 4px 0 0; }
  footer.colophon { margin-top: 64px; padding-top: 22px; border-top: 1px solid var(--rule); font-family: var(--sans); font-size: 12.5px; color: var(--muted); }
  footer.colophon dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 18px; margin: 0; }
  footer.colophon dt { font-weight: 600; color: var(--ink); }
  footer.colophon dd { margin: 0; }
  @media print {
    body { background: #fff; font-size: 11.5pt; }
    .page { padding: 0; max-width: none; }
    nav.toc { display: none; }
    a { color: inherit; text-decoration: none; }
  }${hasChecked ? CHECKED_QUOTE_STYLE : ''}${language ? RTL_STYLE : ''}
</style>
</head>
<body>
<article class="page">
  <header class="masthead">
    <p class="kicker">${escapeHtml(meta.projectName)} · digestgram</p>
    <h1${dirOf(doc.title)}>${inline(doc.title)}</h1>
    ${doc.subtitle ? `<p class="subtitle"${dirOf(doc.subtitle)}>${inline(doc.subtitle)}</p>` : ''}
    <div class="dateline">
      <span${ltr}>${escapeHtml(meta.windowFrom)} → ${escapeHtml(meta.windowTo)}</span>
      <span${ltr}>${countWords(meta.channelsCount, 'channel')}</span>
      <span${ltr}>${countWords(meta.postsInDigest, 'post')} in digest</span>
      <span${ltr}>depth ${meta.depth}</span>${meta.length ? `\n      <span${ltr}>${meta.length} digest</span>` : ''}
    </div>
  </header>

  <div class="summary"><p${dirOf(doc.summary)}>${inline(doc.summary)}</p></div>
  ${themes}
  <nav class="toc"><ol>${toc}</ol></nav>

  ${sectionsHtml}
  ${notableHtml}
  ${sourcesHtml}

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>${ownDirection(inline(meta.topicStatement || '—'))}</dd>
      <dt>Funnel</dt><dd>${ownDirection(`${meta.postsConsidered.toLocaleString('en-US')} posts read → ${meta.postsInDigest.toLocaleString('en-US')} in digest`)}</dd>
      <dt>Models</dt><dd>${ownDirection(escapeHtml(models || '—'))}</dd>
      <dt>Cost</dt><dd>${priceWords(meta.costUsd, meta.subscriptionTokens, formatMoney)}</dd>
      <dt>Generated</dt><dd>${ownDirection(escapeHtml(meta.generatedAt))}</dd>
    </dl>
  </footer>
</article>
</body>
</html>`;
}
