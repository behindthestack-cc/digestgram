// The files of a digest's export: its stored HTML made to stand alone, the same as Markdown, and the
// method note, with the words and values of the digest's page.

import { madeFromOfDigest } from '../db/analyses.js';
import { selectionDetail } from '../db/overview.js';
import { sourcesOf } from '../pipeline/sources.js';
import type { SourceInfo } from '../pipeline/renderer.js';
import { TRANSLATIONS_NOTE } from '../../shared/analysisWords.js';
import { formatNumber, formatUsd } from '../../shared/format.js';
import { isLanguageCode, LANGUAGES } from '../../shared/languages.js';
import { CRITERIA_FIELD_WORDS, DIGEST_LANGUAGE_AUTO, digestSettings, utcTime, valueText } from '../../shared/snapshotWords.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Digest, DigestBlock } from '../../shared/types.js';
import type { MadeFrom } from '../../shared/analyses.js';
import { EXPORT_STYLE, toHtml, toMarkdown, type Block, type Inline } from './doc.js';
import { at, originBlocks } from './note.js';

/** The writer's small inline syntax as the digest's page renders it; only a link to a post stays one. */
function writerText(raw: string, posts: Set<string>): Inline[] {
  const SYNTAX = /\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|(?<![*\w])\*([^*\n]+)\*(?![*\w])|`([^`\n]+)`|(https?:\/\/[^\s<)]+)/g;
  const parts: Inline[] = [];
  let from = 0;
  for (const m of raw.matchAll(SYNTAX)) {
    if (m.index > from) parts.push(raw.slice(from, m.index));
    const [whole, label, url, bold, italic, code, bare] = m;
    if (label !== undefined) parts.push(posts.has(url!) ? { href: url!, text: label } : label);
    else if (bold !== undefined) parts.push({ bold });
    else if (italic !== undefined) parts.push({ italic });
    else if (code !== undefined) parts.push({ code });
    else parts.push(posts.has(bare!) ? { href: bare!, text: bare! } : bare!);
    from = m.index + whole.length;
  }
  if (from < raw.length) parts.push(raw.slice(from));
  return parts;
}

const link = (s: SourceInfo): Inline => ({ href: s.url, text: s.channel });
const posted = (s: SourceInfo) => (s.date ? ` · ${utcTime(s.date)}` : '');

function digestBlocks(digest: Digest, sources: Map<string, SourceInfo>): Block[] {
  const { doc, meta } = digest;
  const urls = new Set([...sources.values()].map((s) => s.url));
  const text = (raw: string) => writerText(raw, urls);
  const used = new Set<string>();

  const block = (b: DigestBlock): Block[] => {
    switch (b.type) {
      case 'paragraph':
        return [{ p: text(b.text) }];
      case 'bullets':
      case 'numbered':
        return [{ list: b.items.map(text) }];
      case 'callout':
        return [{ p: [...(b.title ? [{ bold: b.title } satisfies Inline, ': '] : []), ...text(b.text)] }];
      case 'quote': {
        const source = b.postId ? sources.get(b.postId) : undefined;
        if (b.postId) used.add(b.postId);
        // A checked quote is the post's words, or a labelled translation of them with the original.
        const original = `Original${b.language ? ` in ${b.language}` : ''}`;
        return [
          ...(b.original !== undefined ? [{ p: 'Translation', quiet: true } satisfies Block] : b.language ? [{ p: original, quiet: true } satisfies Block] : []),
          { quote: b.text },
          ...(b.original !== undefined ? [{ p: original, quiet: true } satisfies Block, { quote: b.original } satisfies Block] : []),
          { p: source ? ['— ', link(source), posted(source)] : '— Channel post' },
        ];
      }
    }
  };

  const blocks: Block[] = [
    { h: 1, text: doc.title },
    ...(doc.subtitle ? [{ p: text(doc.subtitle) } satisfies Block] : []),
    { p: `${meta.windowFrom} → ${meta.windowTo} · ${meta.channelsCount} channels · ${meta.postsInDigest} posts in digest · depth ${meta.depth}`, quiet: true },
    { p: text(doc.summary) },
    ...(doc.themes.length ? [{ list: doc.themes.map(text) } satisfies Block] : []),
    ...doc.sections.flatMap((s): Block[] => [{ h: 2, text: s.heading }, ...s.blocks.flatMap(block)]),
  ];
  const notable = doc.notable.flatMap((n) => {
    const source = sources.get(n.postId);
    used.add(n.postId);
    return source ? [[link(source), ': ', ...text(n.why), posted(source)]] : [];
  });
  if (notable.length) blocks.push({ h: 2, text: 'Worth opening' }, { list: notable });
  const cited = [...used].flatMap((k) => (sources.has(k) ? [sources.get(k)!] : [])).sort((a, b) => b.date - a.date);
  if (cited.length) blocks.push({ h: 2, text: 'Sources' }, { list: cited.map((s) => [link(s), posted(s)]) });
  return blocks;
}

const languageName = (v: string) => (isLanguageCode(v) ? LANGUAGES[v].label : v === 'auto' ? DIGEST_LANGUAGE_AUTO : v);

function digestNote(digest: Digest, madeFrom: MadeFrom | null): Block[] {
  const selection = madeFrom ? selectionDetail(madeFrom.selection.id) : null;
  const chosen = Boolean(selection?.fromFindings);
  const { meta } = digest;
  const snapshot = madeFrom?.snapshot ?? null;
  const fromProject = valueOf(snapshot?.criteriaFromProject) ?? [];
  const checked = snapshot?.version === 3 && valueOf(snapshot.quotesChecked) === true;
  const blocks: Block[] = [
    { h: 2, text: 'Method note' },
    {
      p: `Made from what was stored with the digest of ${at(digest.createdAt)}, not by a model. ${TRANSLATIONS_NOTE}`,
      quiet: true,
    },
    { p: checked ? 'Every quote of this digest was checked against its post.' : 'The quotes of this digest weren’t checked against the posts.' },
    ...(meta.note ? [{ p: [{ bold: 'Not every post was read.' }, ' ', meta.note] } satisfies Block] : []),
    { h: 3, text: 'This digest' },
    {
      facts: [
        // What the settings below say isn't said here again.
        ...(snapshot ? [] : ([['Topic', meta.topicStatement || '—']] as [string, string][])),
        ['Window', `${meta.windowFrom} → ${meta.windowTo}`],
        ['channels read', formatNumber(meta.channelsCount)],
        ['posts read', formatNumber(meta.postsConsidered)],
        ['posts in digest', formatNumber(meta.postsInDigest)],
        ['depth', String(meta.depth)],
        ...(snapshot ? [] : Object.entries(meta.models).flatMap(([role, id]): [string, string][] => (id && !(chosen && role === 'jev') ? [[`${role} model`, id]] : []))),
        ['Cost', formatUsd(meta.costUsd)],
        ...(meta.appVersion ? [['Version', meta.appVersion] as [string, string]] : []),
        ...(digest.doc.themes.length ? [['Themes', digest.doc.themes.join(', ')] as [string, string]] : []),
      ],
    },
  ];
  blocks.push({ h: 3, text: 'What shaped it' });
  if (!snapshot) blocks.push({ p: 'unknown: nothing was kept about how this digest was made.' });
  else {
    if (fromProject.length) {
      blocks.push({ p: `What the selection asked for isn't fully known. Taken from the project instead: ${fromProject.map((f) => CRITERIA_FIELD_WORDS[f] ?? f).join(', ')}.` });
    }
    blocks.push({
      facts: [
        // Where the digest asked what its selection asked, the selection's criteria below say it.
        ...(!chosen && selection?.snapshot && fromProject.length === 0
          ? []
          : ([
              ['Topic', valueText(snapshot.topicStatement)],
              ['Coverage', valueText(snapshot.coverage, (v) => v)],
              ['Filter rules', valueText(snapshot.filterRules, (v) => v)],
            ] as [string, string | string[]][])),
        ['Sections', valueText(snapshot.sections, (v) => v)],
        ['Source note', valueText(snapshot.sourceNote, (v) => v || 'none')],
        ['Language', valueText(snapshot.language, languageName)],
        ...(snapshot.version === 3 ? [['Instructions to the readers', valueText(snapshot.instructions)] as [string, string | string[]]] : []),
        ...digestSettings(snapshot)
          // The window is said above.
          .filter((f) => !f.label.startsWith('Window ') && !(chosen && f.label === 'Jev model'))
          .map(({ label, value, format }): [string, string | string[]] => [label, valueText(value, format)]),
      ],
    });
  }
  return [...blocks, ...originBlocks(madeFrom?.selection.id ?? null)];
}

/**
 * The stored HTML, with nothing left that a browser would fetch, links to the posts only, the
 * originals open so that they print, each text on its own side, and the method note at its end.
 * The stored digest stays as it is.
 */
function standalone(html: string, posts: Set<string>, note: Block[]): string {
  return html
    .replace(/<link [^>]*>\n?/g, '')
    .replace(/<a href="(?!#)([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (all, href: string, label: string) =>
      // A channel's name in the other direction would pull the date beside it into its own.
      posts.has(href) ? all.replace(`>${label}</a>`, `><bdi>${label}</bdi></a>`) : label,
    )
    .replace(/<details>/g, '<details open>')
    .replace('</style>', `${EXPORT_STYLE}\n  p, li, h1, h2, h3, blockquote, dd { unicode-bidi: plaintext; text-align: start; }\n</style>`)
    .replace('\n</article>', `\n<section id="method-note">\n${toHtml(note)}\n</section>\n</article>`);
}

export function digestFiles(digest: Digest) {
  const madeFrom = madeFromOfDigest(digest.id);
  const sources = madeFrom ? sourcesOf(madeFrom.selection.id) : new Map<string, SourceInfo>();
  const note = digestNote(digest, madeFrom);
  const posts = new Set([...sources.values()].map((s) => s.url));
  // Without the selection the posts are unknown: the links the page made itself are those to Telegram.
  const allowed = posts.size > 0 ? posts : new Set([...digest.html.matchAll(/<a href="(https:\/\/t\.me\/[^"]*)"/g)].map((m) => m[1]!));
  const escapedAllowed = new Set([...allowed].map((u) => u.replace(/&/g, '&amp;')));
  return {
    'digest.html': standalone(digest.html, escapedAllowed, note),
    'digest.md': toMarkdown([...digestBlocks(digest, sources), ...note]),
    'method.md': toMarkdown(note),
  };
}
