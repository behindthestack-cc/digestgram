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

/** The languages the measurement is about. */
const MEASURED = ['fa', 'ru'] as const;
const NAMES: Record<string, string> = { fa: 'Persian', ru: 'Russian' };

const LOW_AGREEMENT = 0.7;
const LOW_KAPPA = 0.4;

/** Which of these languages the comments are in, told by their letters. */
export function languagesOfComments(texts: string[]): string[] {
  // All of one script together: a single short comment says too little of its language.
  const scripts = [/\p{Script=Arabic}/u, /\p{Script=Cyrillic}/u].map((script) => texts.filter((t) => script.test(t)).join('\n'));
  const found = scripts.map((text) => (text ? postLanguage(text) : null));
  return MEASURED.filter((lang) => found.includes(lang));
}

const numberWord = (n: number): string => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
const listed = (names: string[]) => names.join(' and ');
const low = ({ of, agree, kappa }: Agreement) => of > 0 && (agree / of < LOW_AGREEMENT || (kappa !== null && kappa < LOW_KAPPA));

/**
 * One sentence or two for a set whose comments are in these languages; null when none of them is one
 * the measurement is about. An answer of another wording or model was not measured.
 */
export function reliabilitySentence(languages: string[], measurement: Measurement, asked: { wording: number; jevModel: string }): string | null {
  if (languages.length === 0) return null;
  const names = listed(languages.map((l) => NAMES[l]!));
  const m = measurement.measured && measurement.wording === asked.wording && measurement.jevModel === asked.jevModel ? measurement : null;
  if (!m || languages.some((l) => !m.languages[l])) return `How well Jev judges comments in ${names} has not been measured.`;
  // The sample's languages, where they aren't the ones just named.
  const tried = listed(Object.keys(m.languages).sort().map((l) => NAMES[l] ?? l));
  const channels = Object.values(m.languages).reduce((n, l) => n + l.channels, 0);
  const sentence =
    `How well Jev judges comments in ${names} was only tried on a small sample: ` +
    `${m.sample} comments under ${numberWord(m.posts)} posts of ${numberWord(channels)} channels${tried === names ? '' : ` in ${tried}`}. ` +
    'For and against can be mixed up, above all under short or ironic posts, so a share is a hint to read the comments and not a result.';

  const lowIn = (question: 'stance' | 'hostile') => languages.filter((l) => low(m.languages[l]![question])).map((l) => NAMES[l]!);
  const stance = lowIn('stance');
  const hostile = lowIn('hostile');
  const about = [
    ...(stance.length ? [`about the stance of ${listed(stance)} comments`] : []),
    ...(hostile.length ? [`about which ${listed(hostile)} comments are hostile`] : []),
  ];
  return about.length ? `${sentence} In it, a second, stronger model often disagreed with Jev ${about.join(' and ')}, so read these numbers with care.` : sentence;
}
