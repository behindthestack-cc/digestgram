// What asking a question will cost and how long it takes, from the requests that would be sent: the
// same parts (readers/split.ts), the same requests (readers/read.ts, reconciler/requests.ts) and the prices
// of the chosen models. What the readers will find isn't known before: made-up findings stand for it, and
// what the models write rests on the constants below, a low and a high one of each.

import { getConfig } from '../config.js';
import { readersAtOnce } from '../readers/limits.js';
import { MOST_HALVINGS, readerRequest } from '../readers/read.js';
import type { EntryComment, ReaderPost } from '../readers/split.js';
import { amongAsked, entriesFor, withComments } from './posts.js';
import { saidIn, type Stage } from '../reconciler/prompt.js';
import { CHECK_MAX_TOKENS, checkRequests, MOST_CHECKED_SETS, requestsAtMost, type Evidence, type Material, type Request } from '../reconciler/requests.js';
import { priceOf, tokensBy, type Price, type TokensPerLetter } from '../selections/estimate.js';
import { LANGUAGES } from '../../shared/languages.js';
import { UNCLEAR } from '../../shared/questions.js';
import type { QuestionSnapshot } from '../snapshot.js';
import { recorded } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { QuestionEstimate } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';
import { asking, must, questionParts, questionTask, reconcilerSettings } from './task.js';
import { defaultReader, defaultReconciler, POSTS_OWN } from './snapshotFor.js';
import { drawPosts } from './draw.js';
import { keptOf } from './estimateKept.js';
import { measuredByTrial, type Measured } from './fromTrial.js';

// The constants marked "measured" come from real readers (minimax-m3.1-flash, #104): one question to 1,015
// posts in Persian with effort medium, and another six times to 67 posts in Russian, with low and medium.

/** Tokens per letter of a chat model, measured: 41 requests of 2,900 to 21,600 tokens. Jev's differ (selections/estimate.ts). */
const CHAT_TOKENS: TokensPerLetter = { latin: 0.3, cyrillic: 0.37, arabic: 0.62, other: 0.7 };
export const chatTokens = (text: string): number => tokensBy(CHAT_TOKENS, text);

// Nobody knows before how much the models will find and think, so the cost is a range: a low end and a
// high one. Both ends were fitted to the four real runs of #104 and #125/#127, whose dense posts had 0.7,
// 2.2, 2.4 and 3.4 findings each.

export const FINDINGS_PER_POST = { low: 0.7, high: 3.5 };

/** After a trial of the same question, its own findings and tokens a post, this much less and more. */
const AROUND_TRIAL = { low: 0.75, high: 1.35 };

/** After a trial, the same of its findings a comment: one run's trial and its question gave 0.92 and 1.31 of the same comments. */
const AROUND_TRIAL_COMMENTS = { low: 0.65, high: 1.6 };

// The findings of a comment with words go by its length in characters (#125). Measured on one real run
// of one set, 74 comments under 3 posts, 0.92 findings each in its trial and 1.31 in the question: under
// 100 characters 0.9, 100 to 400 characters 1.2, above 400 characters 3.9. Being one run, the ends are
// wide: about half and twice of that.
const BY_LENGTH = [
  { under: 100, low: 0.4, high: 1.8 },
  { under: 401, low: 0.6, high: 2.4 },
  { under: Infinity, low: 1.8, high: 6 },
];

const byLength = (comment: EntryComment, end: End): number => BY_LENGTH.find((b) => comment.text.length < b.under)![end];

export type End = keyof typeof FINDINGS_PER_POST;

const quick = (effort: ReturnType<typeof questionTask>['reasoningEffort']): boolean => effort === 'low' || effort === 'minimal';

/**
 * A reader's thinking as a share of what it was given. Measured with low on parts of 12,000 letters:
 * 0.6 on average, hardly any for some. The other efforts think more.
 */
const thinkingShare = (effort: ReturnType<typeof questionTask>['reasoningEffort']): { low: number; high: number } =>
  quick(effort) ? { low: 0.2, high: 0.65 } : { low: 0.3, high: 0.9 };

// A reader whose expected answer is longer than its room is cut off: it is paid in full, and its
// halves are asked, as often as readers/read.ts does it.

/**
 * What the readers of a digest and the filter model of its comparison are taken to think about one post.
 * Measured with low: 168 for 67 dense posts; with medium: 96 for 1,015, 417 for the 67.
 */
export const thinkingPerPost = (effort: ReturnType<typeof questionTask>['reasoningEffort']): number => (quick(effort) ? 60 : 90);

/** The most letters of a quote; a shorter post is quoted whole. Measured: 112 to 171 on average. */
const QUOTE_CHARS = 150;
/** The letters of one value of a free column. Measured: 24 to 38 on average. */
const VALUE_CHARS = 30;

/**
 * What the reconciler writes: for the answer 1,500 tokens, about 900 words, and the number of each
 * finding; where it groups, the numbers again. Its thinking is measured for minimax-m4 with low: the
 * request that writes the answer wrote 1,900 to 12,100 tokens, mostly thinking. The other requests
 * think little. The other efforts are assumed.
 *
 * For a question of few parts the time shown is mostly this thinking, and too long: one run of 74
 * comments under 3 posts took 28 seconds, shown 143 (#125). It stays with comments too: a question of
 * few posts without them is shown the same way, so that reading comments would look faster than not
 * reading them, and one run doesn't say how much of its time was the writer's.
 */
const reconcilerThinking = (stage: Stage, effort: ReturnType<typeof questionTask>['reasoningEffort']): { low: number; high: number } => {
  if (stage === 'write') return quick(effort) ? { low: 1000, high: 10_000 } : { low: 2000, high: 14_000 };
  return quick(effort) ? { low: 500, high: 2000 } : { low: 1500, high: 8000 };
};
const ANSWER_TOKENS = 1500;
const ANSWER_TOKENS_PER_FINDING = 3;
const GROUPING_TOKENS_PER_FINDING = 6;

/** Seconds before a model starts to write, and its tokens a second. The reader's are measured, the reconciler's as #106's review assumed them. */
const READER = { wait: 1, speed: 290 };
const RECONCILER = { wait: 3, speed: 65 };

interface Sizes {
  inputTokens: number;
  outputTokens: number;
}

/** One reader's request, and at the high end those that follow where it is cut off. */
function halvedSizes(inputTokens: number, shared: number, outputTokens: number, limit: number, posts: number, halvings: number): Sizes[] {
  if (outputTokens <= limit || posts < 2 || halvings === 0) return [{ inputTokens, outputTokens: Math.min(limit, outputTokens) }];
  const half = () => halvedSizes(shared + (inputTokens - shared) / 2, shared, outputTokens / 2, limit, posts / 2, halvings - 1);
  return [{ inputTokens, outputTokens: limit }, ...half(), ...half()];
}

const namedValues = (columns: { name: string }[], { values }: { values: { value: string }[] }) =>
  Object.fromEntries(columns.map((c, at) => [c.name, values[at]!.value]));

/** The comments of an entry that are asked about. */
const askedOf = (entry: ReaderPost): EntryComment[] => entry.comments?.filter((c) => !c.context) ?? [];

/** The readers' requests at one end of the range, and what they would write: their thinking and the findings. */
function readerSizes(snapshot: QuestionSnapshot, parts: ReaderPost[][], end: End, measured: Measured | null): Sizes[] {
  const task = questionTask(snapshot);
  const { columns } = asking(snapshot);
  const assumed = assumedFinding(snapshot);
  const share = thinkingShare(task.reasoningEffort)[end];
  const ofComment = (entry: ReaderPost, place: number, comment: EntryComment) => {
    const { quote, translation, values } = assumed(entry, place, comment);
    return chatTokens(JSON.stringify({ post: place + 1, comment: 1, quote, translation, values: namedValues(columns, { values }) }));
  };
  // What the findings of a part's comments take, each comment's by its length.
  const ofComments = (part: ReaderPost[]) =>
    part.reduce((n, entry, i) => askedOf(entry).reduce((sum, comment) => sum + byLength(comment, end) * ofComment(entry, i, comment), n), 0);
  return parts.flatMap((part) => {
    const request = readerRequest(task, part);
    const system = chatTokens(request.system ?? '');
    const inputTokens = system + chatTokens(request.user);
    // A post that stands in several entries gives its own findings once.
    const posts = part.filter((entry) => !entry.repeated);
    const written = () =>
      part.reduce((n, post, i) => {
        if (post.repeated) return n;
        const { quote, translation, values } = assumed(post, i);
        return n + chatTokens(JSON.stringify({ post: i + 1, quote, translation, values: namedValues(columns, { values }) }));
      }, 0);
    // A trial measured what the reader writes for a text: for a post, and with comments for each of them too.
    const outputTokens = measured
      ? (posts.length + part.reduce((n, entry) => n + askedOf(entry).length, 0)) *
        measured.outputTokensPerText *
        (snapshot.comments ? AROUND_TRIAL_COMMENTS : AROUND_TRIAL)[end]
      : share * inputTokens + FINDINGS_PER_POST[end] * written() + (snapshot.comments ? ofComments(part) : 0);
    const limit = request.maxTokens ?? Infinity;
    // With comments the high end is all the output, however it is split, and the low end at most the
    // limit: halving as below can be cheaper for a set that goes into more parts, and so make more or
    // longer comments look cheaper. What an answer that is cut off costs on top is left to the margin of
    // the findings above.
    if (snapshot.comments) return [{ inputTokens, outputTokens: end === 'high' ? outputTokens : Math.min(limit, outputTokens) }];
    return end === 'high' ? halvedSizes(inputTokens, system, outputTokens, limit, part.length, MOST_HALVINGS) : [{ inputTokens, outputTokens: Math.min(limit, outputTokens) }];
  });
}

/** Findings a post at one end: the range that all questions have, or that around the trial's. */
const perPost = (end: End, measured: Measured | null): number =>
  measured?.findingsPerPost != null ? measured.findingsPerPost * AROUND_TRIAL[end] : FINDINGS_PER_POST[end];

/** The same of one comment: by its length, or around what a trial found of a comment. */
const perComment = (end: End, measured: Measured | null) => (comment: EntryComment): number =>
  measured?.findingsPerComment != null ? measured.findingsPerComment * AROUND_TRIAL_COMMENTS[end] : byLength(comment, end);

const sumOf = (comments: EntryComment[], each: (comment: EntryComment) => number): number => comments.reduce((n, c) => n + each(c), 0);

const costOf = (all: Sizes[], price: Price): number =>
  all.reduce((sum, s) => sum + s.inputTokens * price.prompt + s.outputTokens * price.completion, 0) / 1_000_000;

/** The letters repeated, for a text nobody has written yet: what it costs depends on its script. */
const filled = (letters: string, length: number): string => letters.repeat(Math.ceil(length / letters.length)).slice(0, length);

/**
 * A made-up finding of a post: its own words, and a translation and values in letters of the answer's
 * language. Two findings share a value: the 635 of the real question had 342 names.
 */
function assumedFinding(snapshot: QuestionSnapshot): (post: ReaderPost, place: number, comment?: EntryComment) => Omit<Evidence, 'number'> {
  const { columns, language, question } = asking(snapshot);
  const usual = Object.values(LANGUAGES).find((l) => l.label === language)?.endonym ?? (question.trim() || 'a');
  return (post, place, comment) => {
    const said = comment?.text ?? post.text;
    const letters = language.endsWith(POSTS_OWN) ? said.trim() || 'a' : usual;
    const quote = said.slice(0, QUOTE_CHARS);
    return {
      ...(comment ? { comment: { msgId: comment.msgId, by: 'commenter' as const, commenter: place } } : {}),
      postId: post.postId,
      channelId: post.channelTgId,
      channel: post.channel,
      date: post.date,
      quote,
      translation: filled(letters, quote.length),
      values: columns.map((c) => ({ value: c.type === 'list' ? UNCLEAR : `${filled(letters, VALUE_CHARS)} ${place >> 1}` })),
      text: post.text,
      isForward: false,
    };
  };
}

const assumedCount = (posts: number, each: number): number => (posts === 0 ? 0 : Math.max(1, Math.round(posts * each)));

/** The findings the answer would be written from, spread evenly over the posts, and over the comments that are read. */
function assumedEvidence(snapshot: QuestionSnapshot, posts: ReaderPost[], each: number, eachComment: (comment: EntryComment) => number): Evidence[] {
  const count = assumedCount(posts.length, each);
  const assumed = assumedFinding(snapshot);
  const ofPosts = Array.from({ length: count }, (_, i) => ({ number: i + 1, ...assumed(posts[Math.floor((i * posts.length) / count)]!, i) }));
  if (!snapshot.comments) return ofPosts;
  const comments = entriesFor(snapshot, posts).flatMap((entry) => askedOf(entry).map((comment) => ({ entry, comment })));
  // Spread by what each comment is taken to give, so that the long ones have more of them.
  const sums: number[] = [];
  for (const { comment } of comments) sums.push((sums.at(-1) ?? 0) + eachComment(comment));
  const total = sums.at(-1) ?? 0;
  const more = assumedCount(comments.length, total / comments.length);
  let at = 0;
  const ofComments = Array.from({ length: more }, (_, i) => {
    while (at < sums.length - 1 && sums[at]! <= (i * total) / more) at++;
    const { entry, comment } = comments[at]!;
    return { number: count + i + 1, ...assumed(entry, i, comment) };
  });
  return [...ofPosts, ...ofComments];
}

/** Of this many findings, one set of two is assumed to say the same and so to be checked: real ones had one in 11. */
const CHECKED_EVERY = 10;

/** The requests that check groups, for groups made up of neighbours. */
function assumedChecks(from: Material): Request[] {
  const groups = from.findings.flatMap((f, i) => {
    const next = from.findings[i + 1];
    return i % CHECKED_EVERY === 0 && next ? [{ text: saidIn(f), findings: [f.number, next.number] }] : [];
  });
  return checkRequests(from, groups).map((r) => r.request);
}

const commentsOf = ({ comments }: QuestionSnapshot): Pick<Material, 'comments'> => (comments ? { comments: { ...comments, onlyOf: comments.only?.of } } : {});

/** All requests that the reconciler is expected to send for these findings; a check only where some may be put together. */
export const expectedRequests = (snapshot: QuestionSnapshot, findings: Evidence[], read: number): Request[] => {
  if (findings.length === 0) return [];
  const from: Material = { asking: asking(snapshot), findings, read, settings: reconcilerSettings(snapshot), ...commentsOf(snapshot) };
  const unchecked = requestsAtMost(from);
  return unchecked.some((r) => r.stage === 'group' || r.stage === 'merge') ? [...unchecked, ...assumedChecks(from)] : unchecked;
};

/** The reconciler's requests for the assumed findings, if no two of them say the same. */
export function answerRequests(snapshot: QuestionSnapshot, posts: ReaderPost[], each: number = FINDINGS_PER_POST.low): Request[] {
  const findings = assumedEvidence(snapshot, posts, each, perComment('low', null));
  return findings.length === 0 ? [] : requestsAtMost({ asking: asking(snapshot), findings, read: posts.length, settings: reconcilerSettings(snapshot), ...commentsOf(snapshot) });
}

/** `grouped` is how many findings one request that groups has at most. */
function answerSize({ stage, system, user }: Request, findings: number, grouped: number, snapshot: QuestionSnapshot, end: End): Sizes {
  // At the high end every finding is grouped by itself, and its number written wherever it goes.
  const each = end === 'high' ? GROUPING_TOKENS_PER_FINDING : 0;
  const written = {
    write: ANSWER_TOKENS + ANSWER_TOKENS_PER_FINDING * findings,
    group: each * grouped,
    check: ANSWER_TOKENS_PER_FINDING * MOST_CHECKED_SETS,
    names: 0,
    merge: 0,
  };
  const thinking = reconcilerThinking(stage, valueOf(snapshot.reconciler.reasoningEffort) ?? null)[end];
  const set = must(valueOf(snapshot.reconciler.maxTokens));
  const limit = stage === 'check' ? Math.min(set, CHECK_MAX_TOKENS) : set;
  return { inputTokens: chatTokens(system) + chatTokens(user), outputTokens: Math.min(limit, thinking + written[stage]) };
}

export interface Range {
  low: number | null;
  high: number | null;
}

/** What each of these requests would be given and write. */
function answerSizesOf(requests: Request[], findings: number, snapshot: QuestionSnapshot, end: End): Answered[] {
  const grouped = findings / Math.max(1, requests.filter((r) => r.stage === 'group').length);
  return requests.map((r) => ({ stage: r.stage, size: answerSize(r, findings, grouped, snapshot, end) }));
}

/** What asking the reconciler about these findings costs; nothing without a finding, unknown without a price. */
export function answerCost(snapshot: QuestionSnapshot, findings: Evidence[], read: number, price: Price | null): Range {
  if (findings.length === 0) return { low: 0, high: 0 };
  if (!price) return { low: null, high: null };
  const requests = expectedRequests(snapshot, findings, read);
  const at = (end: End) => costOf(answerSizesOf(requests, findings.length, snapshot, end).map((a) => a.size), price);
  return { low: at('low'), high: at('high') };
}

export interface Prices {
  reader: Price | null;
  reconciler: Price | null;
}

export async function pricesOf(models: { reader?: string; reconciler?: string } | undefined): Promise<Prices> {
  const [reader, reconciler] = await Promise.all([
    priceOf(models?.reader ?? defaultReader(), 'chat'),
    priceOf(models?.reconciler ?? defaultReconciler(), 'chat'),
  ]);
  return { reader, reconciler };
}

/** How long these requests take, `atOnce` of them at a time. */
function secondsOf(all: Sizes[], { wait, speed }: typeof READER, atOnce: number): number {
  const each = all.reduce((n, s) => n + wait + s.outputTokens / speed, 0) / Math.max(1, all.length);
  return Math.ceil(all.length / atOnce) * each;
}

export interface Answered {
  stage: Stage;
  size: Sizes;
}

/** What the reconciler would get and write. */
function answerSizesAt(snapshot: QuestionSnapshot, posts: ReaderPost[], end: End, measured: Measured | null): Answered[] {
  const findings = assumedEvidence(snapshot, posts, perPost(end, measured), perComment(end, measured));
  return answerSizesOf(expectedRequests(snapshot, findings, posts.length), findings.length, snapshot, end);
}

export type AnswerSizes = Record<End, Answered[]>;

const answerSizes = (snapshot: QuestionSnapshot, posts: ReaderPost[], measured: Measured | null): AnswerSizes => ({
  low: answerSizesAt(snapshot, posts, 'low', measured),
  high: answerSizesAt(snapshot, posts, 'high', measured),
});

/**
 * The same, kept from one pause in typing to the next: made without the typed question and the
 * columns' descriptions, whose letters are added to each request after. A question in its own
 * language is filled in by its first letters, which stay while it is being written.
 */
export function keptAnswerSizes(selectionId: Id, snapshot: QuestionSnapshot, measured: Measured | null = null): AnswerSizes {
  const { question, columns, language } = asking(snapshot);
  const endonym = Object.values(LANGUAGES).some((l) => l.label === language);
  const sample = endonym ? '' : question.trim().slice(0, 30);
  const blank: QuestionSnapshot = {
    ...snapshot,
    question: recorded(sample),
    columns: recorded(columns.map((c) => ({ ...c, description: '' }))),
  };
  const { posts, answers } = keptOf(selectionId);
  const made = answers.get(JSON.stringify([blank, measured?.findingsPerPost, measured?.findingsPerComment]), () => answerSizes(blank, amongAsked(blank, posts), measured));
  const typed = chatTokens(question) - chatTokens(sample) + columns.reduce((n, c) => n + chatTokens(c.description), 0);
  const whole = (all: Answered[]) => all.map(({ stage, size }) => ({ stage, size: { ...size, inputTokens: size.inputTokens + typed } }));
  return { low: whole(made.low), high: whole(made.high) };
}

/**
 * The estimate for these posts, readers and answer together. `parts` are the readers' requests, which
 * are fewer where only missing parts are read (#109); the answer is always written from all posts.
 * `measured` is what a trial of this question found.
 */
export function estimateOf(
  snapshot: QuestionSnapshot,
  posts: ReaderPost[],
  prices: Prices,
  {
    parts = questionParts(snapshot, posts),
    measured = null,
    answer = answerSizes(snapshot, posts, measured),
  }: { parts?: ReaderPost[][]; answer?: AnswerSizes; measured?: Measured | null } = {},
): QuestionEstimate {
  const readers = { low: readerSizes(snapshot, parts, 'low', measured), high: readerSizes(snapshot, parts, 'high', measured) };
  const unpriced = [
    ...(prices.reader ? [] : [must(valueOf(snapshot.models.reader))]),
    ...(prices.reconciler ? [] : [must(valueOf(snapshot.models.reconciler))]),
  ];
  const cost = (end: End) =>
    parts.length === 0
      ? 0
      : prices.reader && prices.reconciler
        ? costOf(readers[end], prices.reader) + costOf(answer[end].map((a) => a.size), prices.reconciler)
        : null;
  const comments = snapshot.comments ? entriesFor(snapshot, posts).flatMap(askedOf) : [];
  const assumed = (end: End) =>
    assumedCount(posts.length, perPost(end, measured)) + assumedCount(comments.length, sumOf(comments, perComment(end, measured)) / comments.length);
  const atOnce = Math.max(1, getConfig().llm.maxConcurrency);
  // Each of these steps waits for the one before.
  const steps: Stage[][] = [['group', 'names'], ['merge'], ['check'], ['write']];
  const seconds = (end: End) =>
    secondsOf(readers[end], READER, readersAtOnce(getConfig().llm.maxConcurrency)) +
    steps.reduce((n, stages) => n + secondsOf(answer[end].filter((a) => stages.includes(a.stage)).map((a) => a.size), RECONCILER, atOnce), 0);
  return {
    posts: posts.length,
    parts: parts.length,
    costUsd: cost('low'),
    costHighUsd: cost('high'),
    unpriced: parts.length === 0 ? [] : [...new Set(unpriced)],
    assumedFindings: assumed('low'),
    assumedFindingsHigh: assumed('high'),
    ...(snapshot.comments ? { comments: { read: snapshot.comments.read, posts: snapshot.comments.postsWithComments } } : {}),
    fromTrial: measured !== null,
    // One time, not a range: the middle of the two by their ratio, for they are several times apart.
    seconds: Math.ceil(Math.sqrt(seconds('low') * seconds('high'))),
  };
}

/** What a trial of these drawn posts costs: its readers alone, with no written answer. */
export function trialEstimateOf(snapshot: QuestionSnapshot, drawn: ReaderPost[], price: Price | null): { posts: number; costUsd: number | null; costHighUsd: number | null } {
  if (drawn.length === 0) return { posts: 0, costUsd: 0, costHighUsd: 0 };
  const parts = questionParts(snapshot, drawn);
  const cost = (end: End) => (price ? costOf(readerSizes(snapshot, parts, end, null), price) : null);
  return { posts: drawn.length, costUsd: cost('low'), costHighUsd: cost('high') };
}

const withoutComments = ({ comments: _, ...snapshot }: QuestionSnapshot): QuestionSnapshot => ({ ...snapshot, version: 3 });

/** Of the posts the question would read with the comments of all of them, those that have some of the set. */
function commentedOf(selectionId: Id, { only, comments }: QuestionSnapshot): { posts: number; of: number } {
  const offered = amongAsked({ only }, keptOf(selectionId).posts);
  return { posts: withComments(comments!.setId, offered).length, of: offered.length };
}

export function estimateQuestion(selectionId: Id, snapshot: QuestionSnapshot, prices: Prices, draw: number): QuestionEstimate {
  const posts = amongAsked(snapshot, keptOf(selectionId).posts);
  const measured = measuredByTrial(selectionId, snapshot);
  // What the same question costs without the comments, so that the difference is seen before the start.
  const without = snapshot.comments && estimateOf(withoutComments(snapshot), posts, prices, { measured: measuredByTrial(selectionId, withoutComments(snapshot)) });
  return {
    // Where only the posts with comments are read, the same posts without them are no question to be had.
    ...(without && !snapshot.comments!.only ? { without: { costUsd: without.costUsd, costHighUsd: without.costHighUsd } } : {}),
    ...(snapshot.comments ? { commented: commentedOf(selectionId, snapshot) } : {}),
    ...estimateOf(snapshot, posts, prices, { measured, answer: keptAnswerSizes(selectionId, snapshot, measured) }),
    trial: trialEstimateOf(snapshot, drawPosts(posts, draw), prices.reader),
  };
}
