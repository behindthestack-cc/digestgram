// The files of a digest's export: its stored HTML made to stand alone, the same as Markdown, and the
// method note, with the words and values of the digest's page.

import { isCombinedTopic } from '../../shared/combine.js';
import { digestOriginWords } from '../../shared/originWords.js';
import { madeFromOfDigest } from '../db/analyses.js';
import { selectionDetail } from '../db/overview.js';
import { sourcesOf } from '../pipeline/sources.js';
import { shortenUrl, type SourceInfo } from '../pipeline/renderer.js';
import { countWords } from '../../shared/words.js';
import { formatNumber } from '../../shared/format.js';
import { isLanguageCode, LANGUAGES } from '../../shared/languages.js';
import { withDirections } from '../../shared/storedDigest.js';
import { CRITERIA_FIELD_WORDS, DIGEST_LANGUAGE_AUTO, digestSettings, utcTime, valueText } from '../../shared/snapshotWords.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { DIGEST_TRANSLATION_NOTE } from '../../shared/translationNote.js';
import type { Digest, DigestBlock } from '../../shared/types.js';
import type { MadeFrom } from '../../shared/analyses.js';
import { EXPORT_STYLE, toHtml, toMarkdown, type Block, type Inline } from './doc.js';
import { checkOfDigest } from '../scopeCheck/linked.js';
import { checkBlocks } from './checkNote.js';
import { isolated, at, originBlocks } from './note.js';
import { modelName, priceWords } from '../../shared/subscription.js';

/** The writer's small inline syntax as the digest's page renders it. Only a link to a post stays one; of any other, the address is text. */
function writerText(raw: string, posts: Set<string>): Inline[] {
  const SYNTAX = /\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|(?<![*\w])\*([^*\n]+)\*(?![*\w])|`([^`\n]+)`|(https?:\/\/[^\s<)]+)/g;
  const parts: Inline[] = [];
  let from = 0;
  for (const m of raw.matchAll(SYNTAX)) {
    if (m.index > from) parts.push(raw.slice(from, m.index));
    const [whole, label, url, bold, italic, code, bare] = m;
    if (label !== undefined) parts.push(posts.has(url!) ? { href: url!, text: label } : `${label} (${url!})`);
    else if (bold !== undefined) parts.push({ bold: writerText(bold, posts) });
    else if (italic !== undefined) parts.push({ italic: writerText(italic, posts) });
    else if (code !== undefined) parts.push({ code });
    else parts.push(posts.has(bare!) ? { href: bare!, text: bare! } : bare!);
    from = m.index + whole.length;
  }
  if (from < raw.length) parts.push(raw.slice(from));
  return parts;
}

const link = (s: SourceInfo): Inline => ({ href: s.url, text: s.channel });
const posted = (s: SourceInfo) => (s.date ? ` · ${utcTime(s.date)}` : '');

/** Said before anything of the digest, and in its note. */
const unreadBlocks = ({ meta }: Digest): Block[] => (meta.note ? [{ p: [{ bold: 'Not every post was read.' }, ' ', meta.note] }] : []);

const HOW_IT_WORKS =
  'The reader model read the posts the selection kept, summed each up in a sentence and rated its importance. The writer model wrote the digest from the most important posts in full and from the sentences of further ones.';

const NOT_KEPT = 'unknown: nothing was kept about';

/** Whether its quotes were checked; a digest without its snapshot doesn't say. */
function quotesSentence(snapshot: MadeFrom['snapshot']): string {
  if (!snapshot) return `${NOT_KEPT} whether the quotes were checked against the posts.`;
  return snapshot.version === 3 && valueOf(snapshot.quotesChecked) === true
    ? 'Every quote of this digest was checked against its post.'
    : 'The quotes of this digest weren’t checked against the posts.';
}

function digestBlocks(digest: Digest, sources: Map<string, SourceInfo>, posts: Set<string>): Block[] {
  const { doc, meta } = digest;
  const text = (raw: string) => writerText(raw, posts);
  const used = new Set<string>();

  const block = (b: DigestBlock): Block[] => {
    switch (b.type) {
      case 'paragraph':
        return [{ p: text(b.text) }];
      case 'bullets':
        return [{ list: b.items.map(text) }];
      case 'numbered':
        return [{ list: b.items.map(text), numbered: true }];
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
    { p: `${meta.windowFrom} → ${meta.windowTo} · ${countWords(meta.channelsCount, 'channel')} · ${countWords(meta.postsInDigest, 'post')} in digest · depth ${meta.depth}${meta.length ? ` · ${meta.length} digest` : ''}`, quiet: true },
    ...unreadBlocks(digest),
    { p: text(doc.summary) },
    ...(doc.themes.length ? [{ list: doc.themes.map(text) } satisfies Block] : []),
    ...doc.sections.flatMap((s): Block[] => [{ h: 2, text: s.heading }, ...s.blocks.flatMap(block)]),
  ];
  const notable = doc.notable.flatMap((n) => {
    const source = sources.get(n.postId);
    used.add(n.postId);
    if (source) return [[link(source), ': ', ...text(n.why), posted(source)]];
    // Without its selection no post is known, but why one was worth opening still is.
    return sources.size === 0 ? [text(n.why)] : [];
  });
  if (notable.length) blocks.push({ h: 2, text: 'Worth opening' }, { list: notable });
  const cited = [...used].flatMap((k) => (sources.has(k) ? [sources.get(k)!] : [])).sort((a, b) => b.date - a.date);
  if (cited.length) blocks.push({ h: 2, text: 'Sources' }, { list: cited.map((s) => [link(s), posted(s)]) });
  return blocks;
}

const languageName = (v: string) => (isLanguageCode(v) ? LANGUAGES[v].label : v === 'auto' ? DIGEST_LANGUAGE_AUTO : v);

function digestNote(digest: Digest, madeFrom: MadeFrom | null): Block[] {
  const selection = madeFrom ? selectionDetail(madeFrom.selection.id) : null;
  // Nothing but the two sides' criteria shaped what a combined selection holds (#160).
  const combined = Boolean(selection?.combination) || isCombinedTopic(valueOf(madeFrom?.snapshot?.topicStatement) ?? '');
  const chosen = Boolean(selection?.fromFindings) || Boolean(selection?.fromChanges) || combined;
  const { meta } = digest;
  const snapshot = madeFrom?.snapshot ?? null;
  const fromProject = valueOf(snapshot?.criteriaFromProject) ?? [];
  const blocks: Block[] = [
    { h: 2, text: 'Method note' },
    {
      p: `Made from what was stored with the digest of ${at(digest.createdAt)}, not by a model. ${DIGEST_TRANSLATION_NOTE}`,
      quiet: true,
    },
    { p: quotesSentence(snapshot) },
    ...unreadBlocks(digest),
    ...(snapshot?.version === 3 ? [{ p: HOW_IT_WORKS }] : []),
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
        ...(snapshot ? [] : Object.entries(meta.models).flatMap(([role, id]): [string, string][] => (id && !(chosen && role === 'jev') ? [[`${role} model`, modelName(id)]] : []))),
        ['Cost', priceWords(meta.costUsd, meta.subscriptionTokens)],
        ...(meta.appVersion ? [['Digestgram version', meta.appVersion] as [string, string]] : []),
      ],
    },
  ];
  blocks.push({ h: 3, text: 'What shaped it' });
  if (!snapshot) blocks.push({ p: `${NOT_KEPT} how this digest was made.` });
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
              // A combined selection's topic holds both sides' own, and it has no lists beside them.
              ...(combined
                ? []
                : [
                    ['Coverage', valueText(snapshot.coverage, (v) => v)],
                    ['Filter rules', valueText(snapshot.filterRules, (v) => v)],
                  ]),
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
  if (meta.origins) {
    const { names, posts } = meta.origins;
    blocks.push({ h: 3, text: 'Posts of each side' }, { facts: names.map((name, i): [string, string] => [isolated(name), digestOriginWords(posts[i]!)]) });
  }
  return [...blocks, ...checkBlocks(checkOfDigest(digest.id), 'criteria'), ...originBlocks(madeFrom?.selection.id ?? null)];
}

/**
 * The stored HTML, with nothing left that a browser would fetch, links to the posts only, the
 * originals open so that they print, each text on its own side, a word at the top when posts weren't
 * read, and the method note at its end. The stored digest stays as it is.
 *
 * What is put in is given by functions: in a plain text `replace` would read a `$` of a name or topic.
 */
function standalone(digest: Digest, posts: Set<string>, note: Block[]): string {
  return withDirections(digest.html)
    .replace(/<link [^>]*>\n?/g, '')
    .replace(/<a href="(?!#)([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (all, href: string, label: string) => {
      // A channel's name in the other direction would pull the date beside it into its own.
      if (posts.has(plainUrl(href))) return all.replace(`>${label}</a>`, () => `><bdi>${label}</bdi></a>`);
      // An address the writer wrote as it is was shown shortened.
      return label === shortenUrl(href) ? href : `${label} (${href})`;
    })
    .replace(/<details>/g, '<details open>')
    .replace('</style>', () => `${EXPORT_STYLE}\n  :is(blockquote, dd, .excerpt, ol.notable li, ol.sources li, figure.quote p, #method-note p, #method-note li):not([dir="ltr"], [dir="rtl"]) { unicode-bidi: plaintext; text-align: start; }\n</style>`)
    .replace('</header>', () => `</header>\n${toHtml(unreadBlocks(digest))}`)
    .replace('\n</article>', () => `\n<section id="method-note">\n${toHtml(note)}\n</section>\n</article>`);
}

/** An address as the stored HTML writes it, or as a post has it. */
const plainUrl = (href: string): string => href.replace(/&amp;/g, '&');

export function digestFiles(digest: Digest) {
  const madeFrom = madeFromOfDigest(digest.id);
  const sources = madeFrom ? sourcesOf(madeFrom.selection.id) : new Map<string, SourceInfo>();
  const note = digestNote(digest, madeFrom);
  // Without the selection the posts are unknown: the links the page made itself are those to Telegram.
  const linked = sources.size > 0 ? [...sources.values()].map((s) => s.url) : [...digest.html.matchAll(/<a href="(https:\/\/t\.me\/[^"]*)"/g)].map((m) => plainUrl(m[1]!));
  const posts = new Set(linked);
  return {
    'digest.html': standalone(digest, posts, note),
    'digest.md': toMarkdown([...digestBlocks(digest, sources, posts), ...note]),
    'method.md': toMarkdown(note),
  };
}
