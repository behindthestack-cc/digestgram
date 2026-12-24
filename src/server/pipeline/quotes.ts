// The quotes of a digest, checked against their posts (#118). A digest shows only words the post
// holds, or a translation that says it is one with those words behind it. What the writer says about
// a quote decides nothing: the finder of the findings (readers/closest.ts) looks up the original, and
// code tells whether it is in the digest's language.

import { LANGUAGES, isLanguageCode, matchLanguageName } from '../../shared/languages.js';
import { mostWrittenIn } from '../questions/postsLanguage.js';
import { passageFinder } from '../readers/closest.js';
import { inTurns } from '../readers/turns.js';
import type { DigestBlock, DigestDoc } from '../../shared/types.js';

type Quote = Extract<DigestBlock, { type: 'quote' }>;

/** A quote as the writer gave it, its post known by its key or not at all. */
export interface WriterQuote {
  type: 'quote';
  /** The words the writer says the post has. */
  text: string;
  translation?: string;
  postId?: string;
}

export interface QuoteCounts {
  kept: number;
  /** Kept ones where the post's words differ in form from the writer's. */
  corrected: number;
  notInPost: number;
  noPost: number;
  gistOnly: number;
}

export interface Checking {
  /** The text of each post as the writer was given it, by the key of the post. */
  posts: { key: string; text: string; cut?: true }[];
  /** The keys of the posts the writer got as a gist alone. */
  gistOnly: Set<string>;
  /** The digest's language: a code of the table, or what was stored. */
  language: string;
}

// ---------------------------------------------------------------- languages

const CYRILLIC_CODES = new Set(['ru', 'uk']);

/** The English name of the digest's language, and its script where the code can tell. */
function digestLanguage(language: string): { name: string; script: Script | null } {
  if (/^(persian|farsi|fa|فارسی)$/i.test(language.trim())) return { name: 'Persian', script: 'Arabic' };
  if (/^(arabic|ar|العربية)$/i.test(language.trim())) return { name: 'Arabic', script: 'Arabic' };
  const found = isLanguageCode(language) ? ({ status: 'match', code: language } as const) : matchLanguageName(language);
  if (found.status !== 'match') return { name: language, script: null };
  return { name: LANGUAGES[found.code].label, script: CYRILLIC_CODES.has(found.code) ? 'Cyrillic' : 'Latin' };
}

const SCRIPTS = ['Latin', 'Cyrillic', 'Arabic', 'other'] as const;
type Script = (typeof SCRIPTS)[number];

/** The script most letters of a text are written in; null for a text without letters. */
function scriptOf(text: string): Script | null {
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  const letters = count(/\p{L}/gu);
  if (letters === 0) return null;
  const counts = [count(/(?=\p{L})\p{Script=Latin}/gu), count(/(?=\p{L})\p{Script=Cyrillic}/gu), count(/(?=\p{L})\p{Script=Arabic}/gu)];
  counts.push(letters - counts[0]! - counts[1]! - counts[2]!);
  return SCRIPTS[counts.indexOf(Math.max(...counts))]!;
}

// ---------------------------------------------------------------- check

/**
 * The text of a post to search in. A cut one lost its end, and with it whether its last word is whole,
 * so that word is left out. What remains is the start of the stored text: places in it are places there.
 */
const given = ({ text, cut }: Checking['posts'][number]): string => (cut ? text.replace(/…$/, '').replace(/\S+$/u, '') : text);

function* check(quote: WriterQuote, finderOf: (key: string) => ReturnType<typeof passageFinder> | null, { gistOnly, language }: Checking, postText: (key: string) => string, counts: QuoteCounts): Generator<void, Quote | null> {
  const { postId } = quote;
  if (postId === undefined) {
    counts.noPost++;
    return null;
  }
  const finder = finderOf(postId);
  if (!finder) {
    if (gistOnly.has(postId)) counts.gistOnly++;
    else counts.noPost++;
    return null;
  }
  const found = yield* finder(quote.text);
  if (!found?.verified) {
    counts.notInPost++;
    return null;
  }
  counts.kept++;
  if (found.readerQuote !== null) counts.corrected++;

  const wording: Quote = { type: 'quote', postId, text: found.quote, start: found.start, end: found.end };
  const digest = digestLanguage(language);
  // Where the quote doesn't show its language, its post does.
  const name = mostWrittenIn([found.quote]) ?? mostWrittenIn([postText(postId)]);
  if (scriptOf(found.quote) === digest.script && name === digest.name) return wording;

  const translation = quote.translation?.trim() ?? '';
  const script = scriptOf(translation);
  const isTranslation =
    translation !== '' &&
    (digest.script === null || script === null || script === digest.script) &&
    !(yield* passageFinder(found.quote)(translation))?.verified;
  const said = name !== null && name !== digest.name ? { language: name } : {};
  return isTranslation ? { ...wording, text: translation, original: found.quote, ...said } : { ...wording, ...said };
}

/** The document with every quote checked: what can't be shown is gone, and so is a section it leaves empty. */
export async function checkQuotes(doc: DigestDoc, checking: Checking): Promise<{ doc: DigestDoc; counts: QuoteCounts }> {
  const counts: QuoteCounts = { kept: 0, corrected: 0, notInPost: 0, noPost: 0, gistOnly: 0 };
  const texts = new Map(checking.posts.map((p) => [p.key, given(p)]));
  const finders = new Map<string, ReturnType<typeof passageFinder>>();
  const finderOf = (key: string) => {
    const text = texts.get(key);
    if (text === undefined) return null;
    const finder = finders.get(key) ?? passageFinder(text);
    finders.set(key, finder);
    return finder;
  };
  const sections: DigestDoc['sections'] = [];
  for (const section of doc.sections) {
    const blocks: DigestBlock[] = [];
    for (const block of section.blocks) {
      if (block.type !== 'quote') blocks.push(block);
      else {
        const checked = await inTurns(check(block, finderOf, checking, (key) => texts.get(key)!, counts));
        if (checked) blocks.push(checked);
      }
    }
    if (blocks.length > 0) sections.push({ ...section, blocks });
  }
  return { doc: { ...doc, sections }, counts };
}

/** The line of the run's log; null when the writer gave no quote. */
export function quotesLine({ kept, corrected, notInPost, noPost, gistOnly }: QuoteCounts): string | null {
  const reasons = [
    ...(notInPost ? [`${notInPost} not in the post`] : []),
    ...(noPost ? [`${noPost} naming no known post`] : []),
    ...(gistOnly ? [`${gistOnly} of a post given only as a gist`] : []),
  ];
  const left = notInPost + noPost + gistOnly;
  if (kept + left === 0) return null;
  const form = corrected ? ` (${corrected} with the post’s wording in place of the writer’s)` : '';
  return `Quotes: ${kept} kept after checking them against their posts${form}, ${left} left out${left ? `: ${reasons.join(', ')}` : ''}.`;
}
