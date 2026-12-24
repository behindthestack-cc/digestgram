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
  /** The words the writer says the post has; empty when it gave a translation alone. */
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

/** The English name of a digest's language and its script; null for one the code can't tell from others. */
function knownLanguage(language: string): { name: string; script: Script } | null {
  if (/^(persian|farsi|fa|فارسی)$/i.test(language.trim())) return { name: 'Persian', script: 'Arabic' };
  if (/^(arabic|ar|العربية)$/i.test(language.trim())) return { name: 'Arabic', script: 'Arabic' };
  const found = isLanguageCode(language) ? ({ status: 'match', code: language } as const) : matchLanguageName(language);
  if (found.status !== 'match') return null;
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

const RUSSIAN_WORDS = new Set(LANGUAGES.ru.stopwords.filter((word) => !LANGUAGES.uk.stopwords.includes(word)));

/** Letters or words that Russian has and Ukrainian doesn't. */
const showsRussian = (text: string): boolean => /[ыэёъ]/i.test(text) || (text.toLowerCase().match(/\p{L}+/gu) ?? []).some((word) => RUSSIAN_WORDS.has(word));

/**
 * The English name of the language a quote is in, or null. Where the quote doesn't show it, its post
 * does, if that is in the same script. Russian is also what the detector says of Cyrillic that shows nothing.
 */
function languageOf(quote: string, post: string): string | null {
  const own = mostWrittenIn([quote]);
  if (own !== null && (own !== LANGUAGES.ru.label || showsRussian(quote))) return own;
  return scriptOf(post) === scriptOf(quote) ? mostWrittenIn([post]) : null;
}

// ---------------------------------------------------------------- check

/**
 * The text of a post to search in. A cut one lost its end, and with it whether its last word is whole,
 * so that word is left out. What remains is the start of the stored text: places in it are places there.
 */
const given = ({ text, cut }: Checking['posts'][number]): string => (cut ? text.replace(/…$/, '').replace(/\S+$/u, '') : text);

interface DigestLanguage {
  /** Null when the code can't tell it from others. */
  name: string | null;
  script: Script | null;
}

/** What a digest shows for words found in a post: them, or their translation where they are in another language. */
function* shownAs(words: string, translation: string, post: string, digest: DigestLanguage): Generator<void, Pick<Quote, 'text' | 'original' | 'language'>> {
  const script = scriptOf(words);
  // Numbers and signs need no translation.
  if (script === null) return { text: words };
  const name = languageOf(words, post);
  if (name === digest.name && name !== null && script === digest.script) return { text: words };

  // In a language the code can't tell, the digest may be in the very one it would name here.
  const isAnother = name !== null && (digest.name !== null ? name !== digest.name : script !== digest.script);
  const language = isAnother ? { language: name } : {};
  const isTranslation = scriptOf(translation) === digest.script && translation !== '' && !(yield* passageFinder(words)(translation))?.verified;
  return isTranslation ? { text: translation, original: words, ...language } : { text: words, ...language };
}

/** The document with every quote checked: what can't be shown is gone, and so is a section it leaves empty. */
export async function checkQuotes(doc: DigestDoc, { posts, gistOnly, language }: Checking): Promise<{ doc: DigestDoc; counts: QuoteCounts }> {
  const counts: QuoteCounts = { kept: 0, corrected: 0, notInPost: 0, noPost: 0, gistOnly: 0 };
  const texts = new Map(posts.map((p) => [p.key, given(p)]));
  const finders = new Map<string, ReturnType<typeof passageFinder>>();
  const known = knownLanguage(language);
  // The digest's own text shows the script of a language the code can't tell.
  const digest: DigestLanguage = { name: known?.name ?? null, script: known?.script ?? scriptOf(doc.summary) };

  function* check({ postId, text: wrote, translation = '' }: WriterQuote): Generator<void, Quote | null> {
    const post = postId === undefined ? undefined : texts.get(postId);
    if (postId === undefined || post === undefined) {
      counts[postId !== undefined && gistOnly.has(postId) ? 'gistOnly' : 'noPost']++;
      return null;
    }
    const finder = finders.get(postId) ?? passageFinder(post);
    finders.set(postId, finder);
    const found = yield* finder(wrote);
    if (!found?.verified) {
      counts.notInPost++;
      return null;
    }
    counts.kept++;
    if (found.readerQuote !== null) counts.corrected++;
    return { type: 'quote', postId, ...(yield* shownAs(found.quote, translation.trim(), post, digest)), start: found.start, end: found.end };
  }

  const sections: DigestDoc['sections'] = [];
  for (const section of doc.sections) {
    const blocks: DigestBlock[] = [];
    for (const block of section.blocks) {
      const shown = block.type === 'quote' ? await inTurns(check(block)) : block;
      if (shown) blocks.push(shown);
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
