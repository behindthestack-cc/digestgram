/**
 * The report, made by code from the stored answers alone. Neither model is the truth, so it speaks of
 * how often the two say the same and never of how right one is.
 */
import { STANCES } from '../../src/shared/commentNumbers.js';
import type { CommentMeasurement, Agreement } from '../../src/shared/commentReliability.js';
import { keyOf } from './input.js';
import type { Reference } from './reference.js';
import { LENGTHS, type Stored } from './store.js';

/** The file names no channel. The sample was taken from one channel for each language (#124). */
const CHANNELS_PER_LANGUAGE = 1;
/** Under this many comments a share is a count, as on the app's pages. */
const MIN_FOR_SHARE = 20;

type Question = 'stance' | 'hostile';
type Comment = Stored['comments'][number];
type Pair = [string, string];

const HOSTILE = ['hostile', 'not hostile'] as const;
const word = (n: number): string => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
const several = (n: number, noun: string) => `${word(n)} ${noun}${n === 1 ? '' : 's'}`;
const languageName = (code: string) => new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;

/** What the two said of a comment to this question; null unless both answered. */
function pairOf(stored: Stored, c: Comment, question: Question): Pair | null {
  const jev = stored.jev[keyOf(c)]?.[question];
  const judge = stored.judge[keyOf(c)]?.[question];
  if (jev === undefined || judge === undefined) return null;
  if (question === 'stance') return [String(jev), String(judge)];
  return [HOSTILE[Number(jev) >= stored.hostileFrom ? 0 : 1], HOSTILE[judge ? 0 : 1]];
}

const pairsOf = (stored: Stored, comments: Comment[], question: Question): Pair[] => comments.flatMap((c) => {
    const pair = pairOf(stored, c, question);
    return pair ? [pair] : [];
  });

/** Cohen's kappa; null when both always say one and the same, so there is no chance to be beyond. */
export function kappa(pairs: Pair[]): number | null {
  const n = pairs.length;
  if (n === 0) return null;
  const count = (side: 0 | 1, value: string) => pairs.filter((p) => p[side] === value).length;
  const chance = [...new Set(pairs.flat())].reduce((sum, v) => sum + (count(0, v) / n) * (count(1, v) / n), 0);
  const agreed = pairs.filter(([a, b]) => a === b).length / n;
  return chance > 1 - 1e-9 ? null : (agreed - chance) / (1 - chance);
}

/** The 95 % range of a share after Wilson. */
export function wilson(hits: number, n: number): [number, number] {
  const z = 1.96;
  const p = hits / n;
  const middle = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return [Math.max(0, middle - half), Math.min(1, middle + half)];
}

const percent = (share: number) => Math.round(share * 100);

const agreementOf = (pairs: Pair[]): Agreement => ({ of: pairs.length, agree: pairs.filter(([a, b]) => a === b).length, kappa: kappa(pairs) });

function row(label: string, pairs: Pair[]): string {
  const { of, agree, kappa: k } = agreementOf(pairs);
  if (of < MIN_FOR_SHARE) return `| ${label} | ${agree} of ${of} | – | – |`;
  const [low, high] = wilson(agree, of);
  return `| ${label} | ${agree} of ${of} | ${percent(agree / of)} % (${percent(low)} to ${percent(high)} %) | ${k === null ? 'not defined' : k.toFixed(2)} |`;
}

const share = (differ: number, of: number) => `${differ} of ${of}${of >= MIN_FOR_SHARE ? ` (${percent(differ / of)} %)` : ''}`;

const KINDS: [string, (c: Comment) => boolean][] = [
  ...LENGTHS.map((l): [string, (c: Comment) => boolean] => [`length: ${l}`, (c) => c.features.length === l]),
  ['answers another comment', (c) => c.features.answersComment],
  ['answers the post, or a comment that wasn’t in the file', (c) => !c.features.answersComment],
  ['emoji only', (c) => c.features.emojiOnly],
  ['has a question mark', (c) => c.features.question],
];

const languages = (stored: Stored) => [...new Set(stored.posts.map((p) => p.lang))].sort();
const answered = (stored: Stored) => stored.comments.filter((c) => pairOf(stored, c, 'hostile') || pairOf(stored, c, 'stance'));

export function summaryOf(stored: Stored): CommentMeasurement {
  const both = answered(stored);
  return {
    measured: true,
    wording: stored.wording,
    jevModel: stored.jevModel,
    judgeModel: stored.judgeModel,
    sample: stored.comments.length,
    comments: both.length,
    posts: new Set(both.map((c) => c.post)).size,
    languages: Object.fromEntries(
      languages(stored).flatMap((lang) => {
        const mine = both.filter((c) => c.lang === lang);
        if (mine.length === 0) return [];
        const value = {
          comments: mine.length,
          posts: new Set(mine.map((c) => c.post)).size,
          channels: CHANNELS_PER_LANGUAGE,
          stance: agreementOf(pairsOf(stored, mine, 'stance')),
          hostile: agreementOf(pairsOf(stored, mine, 'hostile')),
        };
        return [[lang, value]];
      }),
    ),
  };
}

function whoSaidWhat(pairs: Pair[], choices: readonly string[]): string {
  return [
    `| Jev ↓ · strong model → | ${choices.join(' | ')} |`,
    `|---|${choices.map(() => '---|').join('')}`,
    ...choices.map((jev) => `| ${jev} | ${choices.map((judge) => pairs.filter(([a, b]) => a === jev && b === judge).length).join(' | ')} |`),
  ].join('\n');
}

/** A side on the post: what "mixed" and "unrelated" are not. */
const takesSide = (stance: string) => stance === 'support' || stance === 'oppose';

function sides(pairs: Pair[]) {
  const both = pairs.filter(([a, b]) => takesSide(a) && takesSide(b));
  const same = both.filter(([a, b]) => a === b).length;
  return { both: both.length, same, opposite: both.length - same };
}

const CONFIDENCE_LIMITS = [0, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

/** Under this confidence the app calls a stance "unsure" (#121's constant takes this one's place). */
const UNSURE_BELOW = 0.6;

/** The share of the sides and of the other stances that the app's limit leaves unsure. */
function whatTheLimitDoes(stored: Stored): string {
  const answered = stored.comments.filter((c) => pairOf(stored, c, 'stance'));
  const of = (side: boolean) => answered.filter((c) => takesSide(stored.jev[keyOf(c)]!.stance!) === side);
  const unsure = (list: Comment[]) => list.filter((c) => (stored.jev[keyOf(c)]!.confidence ?? 0) < UNSURE_BELOW).length;
  const sides = of(true);
  const others = of(false);
  const said = `Under ${UNSURE_BELOW}, where the app says “unsure”, are ${unsure(sides)} of the ${sides.length} comments where Jev takes a side, and ${unsure(others)} of the ${others.length} others.`;
  const more = unsure(sides) * others.length > unsure(others) * sides.length;
  return more ? `${said} So there are probably more for and against than a page shows as sure.` : said;
}

/** What is left when only the stances count that Jev gave with at least this confidence. */
function byConfidence(stored: Stored): string {
  const rows = CONFIDENCE_LIMITS.map((limit) => {
    const pairs = pairsOf(stored, stored.comments.filter((c) => limit === 0 || (stored.jev[keyOf(c)]?.confidence ?? -1) >= limit), 'stance');
    const { same, opposite } = sides(pairs);
    const agreed = pairs.filter(([a, b]) => a === b).length;
    return `| ${limit} | ${pairs.length} | ${share(agreed, pairs.length)} | ${pairs.filter(([jev]) => takesSide(jev)).length} | ${same} | ${opposite} |`;
  });
  return [
    '## Stance by Jev’s confidence',
    'Jev says how confident it is of a stance. Each row counts only the comments where that was at least the limit.',
    [
      '| Jev’s confidence at least | comments left | the same stance | Jev takes a side | both take a side: the same | opposite |',
      '|---|---|---|---|---|---|',
      ...rows,
    ].join('\n'),
    whatTheLimitDoes(stored),
  ].join('\n\n');
}

export function renderReport(stored: Stored, reference?: Reference): string {
  const { comments, posts, languages: by } = summaryOf(stored);
  const channels = Object.values(by).reduce((n, l) => n + l.channels, 0);
  const names = languages(stored);
  const all = stored.comments;
  const without = all.length - comments;
  const head = (first: string) => `| ${first} | the same | share (95 % range) | kappa |\n|---|---|---|---|`;

  const questions = (['stance', 'hostile'] as const).map((question) => {
    const title = question === 'stance' ? 'Stance towards the post' : 'Hostile or hateful';
    return [
      `## ${title}`,
      [head('Language'), ...names.map((l) => row(languageName(l), pairsOf(stored, all.filter((c) => c.lang === l), question))), row('all comments', pairsOf(stored, all, question))].join('\n'),
      [head('Post'), ...stored.posts.map((p) => row(`post ${p.post} (${languageName(p.lang)})`, pairsOf(stored, all.filter((c) => c.post === p.post), question)))].join('\n'),
      ...names.map((l) => `Who said what, ${languageName(l)}:\n\n${whoSaidWhat(pairsOf(stored, all.filter((c) => c.lang === l), question), question === 'stance' ? STANCES : HOSTILE)}`),
    ].join('\n\n');
  });

  const differences = [
    '## With which comments they differ',
    'Of the comments of a kind that both answered, on how many they did not say the same. A kind holds few comments, so read a difference between two rows as a hint at most.',
    [
      `| Kind of comment | ${names.flatMap((l) => [`${languageName(l)}: stance`, `${languageName(l)}: hostile`]).join(' | ')} |`,
      `|---|${names.map(() => '---|---|').join('')}`,
      ...KINDS.map(([label, is]) => {
        const cells = names.flatMap((l) =>
          (['stance', 'hostile'] as const).map((q) => {
            const pairs = pairsOf(stored, all.filter((c) => c.lang === l && is(c)), q);
            return share(pairs.filter(([a, b]) => a !== b).length, pairs.length);
          }),
        );
        return `| ${label} | ${cells.join(' | ')} |`;
      }),
    ].join('\n'),
  ].join('\n\n');

  const stances = pairsOf(stored, all, 'stance');
  const direction = sides(stances);
  const intro = [
    `**This rests on ${comments} comments under ${several(posts, 'post')} of ${several(channels, 'channel')}, one topic each.** It can show whether the judging works at all on such comments. It says nothing about a language.`,
    `**The side a comment takes is the weak point to look at.** Of ${stances.length} comments with a stance from both, both took a side (support or oppose) on ${direction.both}: the same side on ${direction.same}, opposite sides on ${direction.opposite}.`,
    reference
      ? `Jev (\`${stored.jevModel}\`, wording ${stored.wording} of the questions) is compared with what a strong model said about the same comments in ${several(reference.runs.length, 'earlier run')} (${reference.runs.map((r) => `\`${r.model}\`, wording ${r.wording}`).join('; ')}). ` +
        `The reference is ${reference.stable} of ${reference.of} comments` +
        (reference.runs.length > 1 ? ': the stable ones, about whose stance those runs all say the same. What they say of hostility is taken from the first of them.' : '.') +
        ` It is another model and no person. Jev counts a comment as hostile from a probability of ${stored.hostileFrom}.`
      : `Jev (\`${stored.jevModel}\`, wording ${stored.wording} of the questions) and a strong model (\`${stored.judgeModel}\`) judged the same comments. Neither is the truth: the numbers say how often they agree, not which one is right. Jev counts a comment as hostile from a probability of ${stored.hostileFrom}.`,
    'Kappa is the agreement beyond chance: 1 when the two always say the same, 0 when they agree no more often than two judges who choose at random, each as often as these do; under 0.4 is weak.',
    ...(without ? [`${without} of the ${all.length} comments of the sample are not counted: without words, without a usable answer, or not in the reference.`] : []),
  ];

  return `${[...intro, ...questions, byConfidence(stored), differences].join('\n\n')}\n`;
}
