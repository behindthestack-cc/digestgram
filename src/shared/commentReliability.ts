// What the page of a comment set says about how far Jev's judgement of its comments was tried (#124).
// The numbers are in commentMeasurement.json, which is the summary.json of
// scripts/comment-judgement.ts.

import { postLanguage } from './postLanguage.js';

export interface Agreement {
  /** The comments both models answered, and on how many they said the same. */
  of: number;
  agree: number;
  /** Cohen's kappa; null when it isn't defined. */
  kappa: number | null;
}

export interface CommentMeasurement {
  measured: true;
  wording: number;
  jevModel: string;
  judgeModel: string;
  /** The comments of the sample, and those of it that the numbers rest on. */
  sample: number;
  comments: number;
  posts: number;
  languages: Record<string, { comments: number; posts: number; channels: number; stance: Agreement; hostile: Agreement }>;
}

export type Measurement = CommentMeasurement | { measured: false };

/** The languages the measurement is about, with their script and the letters by which a single comment is known. */
const MEASURED = {
  fa: { name: 'Persian', script: /\p{Script=Arabic}/u, own: /[پچژگیک]/u },
  ru: { name: 'Russian', script: /\p{Script=Cyrillic}/u, own: /[ыэёъ]/iu },
};
const nameOf = (lang: string): string => MEASURED[lang as keyof typeof MEASURED]?.name ?? lang;

const LOW_AGREEMENT = 0.7;
const LOW_KAPPA = 0.4;

/** A page asks again and again during a run, and all texts of a large set would take seconds each time. */
const TEXTS_READ = 200;
const CHARACTERS_READ = 150;

/** Which of these languages the comments are in, told by the letters of some of them, evenly spread. */
export function languagesOfComments(texts: string[]): string[] {
  const step = Math.max(1, texts.length / TEXTS_READ);
  const some = Array.from({ length: Math.min(texts.length, TEXTS_READ) }, (_, i) => texts[Math.floor(i * step)]!.slice(0, CHARACTERS_READ));
  return Object.entries(MEASURED).flatMap(([lang, { script, own }]) => {
    const written = some.filter((text) => script.test(text));
    // Short comments say too little of their language alone, so all are read as one text. Where most
    // are in another language of the script, such as Ukrainian or Arabic, a clear one is enough.
    const there = written.length > 0 && (postLanguage(written.join('\n')) === lang || written.some((text) => own.test(text) && postLanguage(text) === lang));
    return there ? [lang] : [];
  });
}

const numberWord = (n: number): string => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
const listed = (names: string[]) => names.join(' and ');
const low = ({ of, agree, kappa }: Agreement) => of > 0 && (agree / of < LOW_AGREEMENT || (kappa !== null && kappa < LOW_KAPPA));

/** What every page with a share of comments says in sight, whatever the language. */
export const SHARE_IS_A_HINT = 'A share is a hint and not a result: Jev can mix up for and against, above all under short or ironic posts.';

/**
 * One sentence or two for a set whose comments are in these languages; null when none of them is one
 * the measurement is about. An answer of another wording or model was not measured.
 */
export function reliabilitySentence(languages: string[], measurement: Measurement, asked: { wording: number; jevModel: string }): string | null {
  if (languages.length === 0) return null;
  const names = listed(languages.map(nameOf));
  const m = measurement.measured && measurement.wording === asked.wording && measurement.jevModel === asked.jevModel ? measurement : null;
  if (!m || languages.some((l) => !m.languages[l])) return `How well Jev judges comments in ${names} has not been measured.`;
  // The sample's languages, where they aren't the ones just named.
  const tried = listed(Object.keys(m.languages).sort().map(nameOf));
  const channels = Object.values(m.languages).reduce((n, l) => n + l.channels, 0);
  const sentence =
    `Jev was only tried on a small sample of ${names}: ` +
    `${m.sample} comments under ${numberWord(m.posts)} posts of ${numberWord(channels)} channels${tried === names ? '' : ` in ${tried}`}.`;

  const lowIn = (question: 'stance' | 'hostile') => languages.filter((l) => low(m.languages[l]![question])).map(nameOf);
  const stance = lowIn('stance');
  const hostile = lowIn('hostile');
  const about = [
    ...(stance.length ? [`about the stance of ${listed(stance)} comments`] : []),
    ...(hostile.length ? [`about which ${listed(hostile)} comments are hostile`] : []),
  ];
  return about.length ? `${sentence} In it, a second, stronger model often disagreed with Jev ${about.join(' and ')}, so read these numbers with care.` : sentence;
}
