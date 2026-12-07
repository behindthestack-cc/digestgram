import type { DigestDoc } from '../../src/shared/types.js';

/**
 * The writer A/B script's metric functions (spec #38, ticket #56): pure functions over a digest
 * document, so the style rules the writer prompt sets are measured, not believed.
 */

/** A spelling dictionary: nspell's `correct`. */
export interface SpellChecker {
  correct(word: string): boolean;
}

const MARKDOWN_MARKS = /\*+/g;
const SENTENCE_END = /(?<=[.!?…]["»”')]*)\s+(?=[\p{Lu}\p{N}"«“¿¡(])/u;
const NUMBER = /\p{Nd}+(?:[.,:]\p{Nd}+)*/gu;
const LINK = /(?:https?:\/\/|www\.|t\.me\/)\S+/giu;
const HANDLE = /@[\p{L}\p{N}_]+/gu;
const WORD = /\p{L}+(?:['’-]\p{L}+)*/gu;

export function splitSentences(text: string): string[] {
  return text
    .replace(MARKDOWN_MARKS, '')
    .split(SENTENCE_END)
    .map((s) => s.trim())
    .filter(Boolean);
}

function wordCount(sentence: string): number {
  return sentence.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

export interface SentenceLength {
  count: number;
  average: number;
  /** Nearest-rank 90th percentile of words per sentence. */
  p90: number;
}

export function sentenceLengthStats(sentences: string[]): SentenceLength {
  if (sentences.length === 0) return { count: 0, average: 0, p90: 0 };
  const lengths = sentences.map(wordCount).sort((a, b) => a - b);
  const sum = lengths.reduce((a, b) => a + b, 0);
  return { count: lengths.length, average: sum / lengths.length, p90: lengths[Math.ceil(0.9 * lengths.length) - 1] };
}

export function numbersInSentence(sentence: string): number {
  return (sentence.replace(LINK, ' ').match(NUMBER) ?? []).length;
}

// JS `\b` only knows ASCII letters, so patterns use « (word start) and » (word end), as in the language table.
const unicodeBounds = (source: string): string => source.replace(/«/g, '(?<![\\p{L}\\p{N}])').replace(/»/g, '(?![\\p{L}\\p{N}])');
/** Cue words match in any case. */
const insensitive = (sources: string[]): RegExp => new RegExp(sources.map(unicodeBounds).join('|'), 'giu');
/**
 * Patterns that need a capital letter to mean anything ("per Reuters", not "per cent"): the `i` flag
 * would make \p{Lu} match any letter, so these are case-sensitive. Verbs are lower case, as mid-sentence cues are ("States" in "United States" is a noun).
 */
const sensitive = (sources: string[]): RegExp => new RegExp(sources.map(unicodeBounds).join('|'), 'gu');

/** Per-language attribution patterns: a source named in the text. es, en and ru first; other languages are not measured. */
const ATTRIBUTION: Record<string, RegExp[]> = {
  en: [
    insensitive(['«according to»']),
    sensitive([
      '«(?:said|says|told|reported|reports|claimed|claims|alleged|alleges|stated|states|announced|cited|citing|noted|wrote)»',
      '«(?:[Pp]er|[Vv]ia)\\s+\\p{Lu}',
    ]),
  ],
  es: [
    insensitive([
      '«según»',
      '«de acuerdo con»',
      '«(?:dijo|dice|afirmó|afirma|aseguró|asegura|informó|informa|señaló|señala|declaró|declara|indicó|indica|reportó|reporta|anunció|citando)»',
    ]),
  ],
  ru: [
    insensitive([
      '«по данным»',
      '«по словам»',
      '«по информации»',
      '«(?:сообщил\\p{L}*|сообщает|заявил\\p{L}*|заявляет|утверждает|утверждал\\p{L}*|рассказал\\p{L}*|отметил\\p{L}*|пишет|пишут|написал\\p{L}*|подчеркнул\\p{L}*)»',
    ]),
  ],
};

export interface Attributions {
  perParagraph: number[];
  /** Average attributions per paragraph. */
  average: number;
  /** False when the language has no pattern set: the figures are then zero and mean "not measured". */
  supported: boolean;
}

export function attributionsPerParagraph(paragraphs: string[], language: string): Attributions {
  const res = ATTRIBUTION[language];
  if (!res) return { perParagraph: paragraphs.map(() => 0), average: 0, supported: false };
  const perParagraph = paragraphs.map((p) => res.reduce((n, re) => n + (p.match(re) ?? []).length, 0));
  const average = perParagraph.length ? perParagraph.reduce((a, b) => a + b, 0) / perParagraph.length : 0;
  return { perParagraph, average, supported: true };
}

export interface DigestProse {
  /** The paragraph blocks, for attributions per paragraph. */
  paragraphs: string[];
  /** Sentences of the running text: summary, paragraphs, bullets, callouts, notable reasons. Quotes are the posts' own words and are left out. */
  sentences: string[];
  /** Every string of the writer's own wording, for spelling. */
  strings: string[];
}

export function digestProse(doc: DigestDoc): DigestProse {
  const paragraphs: string[] = [];
  const running: string[] = [doc.summary];
  const strings: string[] = [doc.title, doc.subtitle, doc.summary, ...doc.themes];
  for (const section of doc.sections) {
    strings.push(section.heading);
    for (const b of section.blocks) {
      if (b.type === 'paragraph') {
        paragraphs.push(b.text);
        running.push(b.text);
        strings.push(b.text);
      } else if (b.type === 'bullets' || b.type === 'numbered') {
        running.push(...b.items);
        strings.push(...b.items);
      } else if (b.type === 'callout') {
        running.push(b.text);
        strings.push(b.title, b.text);
      }
    }
  }
  for (const n of doc.notable) {
    running.push(n.why);
    strings.push(n.why);
  }
  return {
    paragraphs,
    sentences: running.flatMap(splitSentences),
    strings: strings.filter((s) => s.trim() !== ''),
  };
}

const skipped = (word: string): boolean => word.length < 2 || /^\p{Lu}/u.test(word);

/** nspell does not break words at hyphens, as hunspell does: a hyphenated word is right when the dictionary knows it or every part passes. */
function isSpelledRight(word: string, checker: SpellChecker): boolean {
  if (skipped(word) || checker.correct(word)) return true;
  return word.includes('-') && word.split('-').every((part) => skipped(part) || checker.correct(part));
}

/**
 * Words the dictionary rejects. Capitalised words (names, sentence starts), @handles, links, numbers and
 * one-letter tokens are not counted: a dictionary cannot judge them, and counting them would bury the
 * lower-case misspellings and glued words the proofreading pass is meant to fix.
 */
export function spellingErrors(strings: string[], checker: SpellChecker): number {
  let errors = 0;
  for (const s of strings) {
    const text = s.replace(MARKDOWN_MARKS, '').replace(LINK, ' ').replace(HANDLE, ' ');
    for (const word of text.match(WORD) ?? []) {
      if (!isSpelledRight(word, checker)) errors++;
    }
  }
  return errors;
}

export interface DigestMetrics {
  attributions: Attributions;
  sentenceLength: SentenceLength;
  sentencesOverTwoNumbers: number;
}

/** The style metrics of one digest (spelling is measured separately: it needs a dictionary). */
export function measureDigest(doc: DigestDoc, language: string): DigestMetrics {
  const prose = digestProse(doc);
  return {
    attributions: attributionsPerParagraph(prose.paragraphs, language),
    sentenceLength: sentenceLengthStats(prose.sentences),
    sentencesOverTwoNumbers: prose.sentences.filter((s) => numbersInSentence(s) > 2).length,
  };
}
