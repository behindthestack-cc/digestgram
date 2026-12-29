// What asking a question will cost and how long it takes, from the requests that would be sent: the
// same parts (readers/split.ts), the same requests (readers/read.ts, reconciler/requests.ts) and the prices
// of the chosen models. What the readers will find isn't known before: made-up findings stand for it, and
// what the models write rests on the constants below, a low and a high one of each.

import { materialOf, mixingOf } from './origins.js';
import { getConfig } from '../config.js';
import { MOST_HALVINGS, readerRequest } from '../readers/read.js';
import type { EntryComment, ReaderPost } from '../readers/split.js';
import { amongAsked, chosenPosts, type KeptSelection } from './posts.js';
import { saidIn, type Stage } from '../reconciler/prompt.js';
import { atMostSteps, CHECK_MAX_TOKENS, checkSteps, MOST_CHECKED_SETS, requestsAtMost, type Evidence, type Material, type Request } from '../reconciler/requests.js';
import type { OriginMaterial } from '../reconciler/origins.js';
import { priceOf, tokenPrice, withTokens, type Price } from '../selections/estimate.js';
import { moreRoom } from '../outputLimit.js';
import { LANGUAGES } from '../../shared/languages.js';
import { countSides, sidesOfLetters } from '../../shared/commentSide.js';
import { UNCLEAR } from '../../shared/questions.js';
import type { QuestionSnapshot } from '../snapshot.js';
import { recorded } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { CostRange, QuestionEstimate } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';
import { asking, entriesFor, must, partsInSteps, questionParts, questionTask, reconcilerSettings } from './task.js';
import { atOnce, each as eachOf, inTurns, type Turns } from '../readers/turns.js';
import { POSTS_OWN } from './snapshotFor.js';
import { modelOf } from '../models/roles.js';
import { drawing } from './draw.js';
import { shared } from './shared.js';
import { Kept } from '../selections/kept.js';
import { measuredByTrial, type Measured } from './fromTrial.js';
import { chatTokens, findingsByLength, findingTokens } from './assumed.js';
import { readersAtOnce } from '../util.js';

export { chatTokens };

// The constants marked "measured" come from real readers (minimax-m3.1-flash, #104): one question to 1,015
// posts in Persian with effort medium, and another six times to 67 posts in Russian, with low and medium.

// Nobody knows before how much the models will find and think, so the cost is a range: a low end and a
// high one. Both ends were fitted to the four real runs of #104 and #125/#127, whose dense posts had 0.7,
// 2.2, 2.4 and 3.4 findings each.

const FINDINGS_PER_POST = { low: 0.7, high: 3.5 };

/** After a trial of the same question, its own findings and tokens a post, this much less and more. */
const AROUND_TRIAL = { low: 0.75, high: 1.35 };

/** The same of its findings a comment: two trials and two questions about the same comments gave 0.92, 1.18, 1.18 and 1.31. */
const AROUND_TRIAL_COMMENTS = { low: 0.65, high: 1.6 };

type End = keyof typeof FINDINGS_PER_POST;

const quick = (effort: ReturnType<typeof questionTask>['reasoningEffort']): boolean => effort === 'low' || effort === 'minimal';

/**
 * A reader's thinking as a share of what it was given. Measured with low on parts of 12,000 letters:
 * 0.6 on average, hardly any for some. The other efforts think more.
 */
const thinkingShare = (effort: ReturnType<typeof questionTask>['reasoningEffort']): { low: number; high: number } =>
  quick(effort) ? { low: 0.2, high: 0.65 } : { low: 0.3, high: 0.9 };

/**
 * With comments the high end leaves this much more room for thinking, once for all parts (#125). How much
 * a reader thinks about a part is chance, which evens out over many parts and not over a few. Measured
 * with low: four readings of the same three parts thought 586, 0, 5,900 and 7,029 tokens, up to 4,432
 * about one part, whatever was found. So the low end has no thinking, and a trial says little about the
 * next reading. The other efforts are assumed.
 */
const thinkingByChance = (effort: ReturnType<typeof questionTask>['reasoningEffort']): number => (quick(effort) ? 5000 : 7000);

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
 * With comments the low end has no thinking (#125): of two questions about 74 comments under 3 posts,
 * one had none in any request, the other 4,750 tokens. They took 28 and 68 seconds; for so few parts
 * the time shown is still too long, with comments and without (#153).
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

/**
 * One reader's request, and at the high end those that follow where it is cut off. `again` is the room
 * with which an entry that can't be halved is asked once more.
 */
function halvedSizes(inputTokens: number, shared: number, outputTokens: number, limit: number, entries: number, halvings: number, again?: number): Sizes[] {
  const first = { inputTokens, outputTokens: Math.min(limit, outputTokens) };
  if (outputTokens <= limit) return [first];
  if (entries < 2 && again) return [first, { inputTokens, outputTokens: Math.min(again, outputTokens) }];
  if (entries < 2 || halvings === 0) return [first];
  const half = () => halvedSizes(shared + (inputTokens - shared) / 2, shared, outputTokens / 2, limit, entries / 2, halvings - 1, again);
  return [first, ...half(), ...half()];
}

const sum = (all: number[]): number => all.reduce((a, b) => a + b, 0);

/** The comments of an entry that are asked about. */
const askedOf = (entry: ReaderPost): EntryComment[] => entry.comments?.filter((c) => !c.context) ?? [];

/** The readers' requests at both ends of the range, and what they would write: their thinking and the findings. */
function* readerSizes(snapshot: QuestionSnapshot, parts: ReaderPost[][], measured: Measured | null): Turns<Record<End, Sizes[]>> {
  const task = questionTask(snapshot);
  const { columns } = asking(snapshot);
  const assumed = assumedFinding(snapshot);
  const read = yield* eachOf(parts, (part) => {
    const request = readerRequest(task, part);
    const shared = chatTokens(request.system ?? '');
    return {
      entries: part.length,
      // A post that stands in several entries gives its own findings once.
      posts: part.filter((entry) => !entry.repeated).length,
      shared,
      inputTokens: shared + chatTokens(request.user),
      limit: request.maxTokens ?? Infinity,
      /** One finding of each post, and one of each comment. */
      ofPosts: sum(part.map((entry, i) => (entry.repeated ? 0 : findingTokens(columns, assumed(entry, i), { post: i + 1 })))),
      ofComments: part.flatMap((entry, i) => askedOf(entry).map((comment) => ({ comment, tokens: findingTokens(columns, assumed(entry, i, comment), { post: i + 1, comment: 1 }) }))),
    };
  });
  const at = (end: End) => {
    const share = thinkingShare(task.reasoningEffort)[end];
    // A trial counts here only where its reader thought more than is assumed.
    const most = Math.max(share, (measured?.withComments?.thinkingShare ?? 0) * AROUND_TRIAL.high);
    const thinking = (inputTokens: number): number => {
      if (!snapshot.comments) return share * inputTokens;
      return end === 'low' ? 0 : most * inputTokens + thinkingByChance(task.reasoningEffort) / parts.length;
    };
    const each = perComment(end, measured);
    return read.flatMap(({ entries, posts, shared, inputTokens, limit, ofPosts, ofComments }) => {
      // Without comments a trial's tokens a post hold all of it. With them they don't: a post and a comment are far apart.
      const outputTokens =
        measured && !snapshot.comments
          ? posts * measured.outputTokensPerPost * AROUND_TRIAL[end]
          : thinking(inputTokens) + perPost(end, measured) * ofPosts + sum(ofComments.map(({ comment, tokens }) => each(comment) * tokens));
      if (end === 'low') return [{ inputTokens, outputTokens: Math.min(limit, outputTokens) }];
      return halvedSizes(inputTokens, shared, outputTokens, limit, entries, MOST_HALVINGS, snapshot.comments && moreRoom(limit));
    });
  };
  return { low: at('low'), high: at('high') };
}

/** Findings a post at one end: the range that all questions have, or that around the trial's. */
const perPost = (end: End, measured: Measured | null): number =>
  measured?.findingsPerPost != null ? measured.findingsPerPost * AROUND_TRIAL[end] : FINDINGS_PER_POST[end];

/** The same of one comment, by its length: the range of all questions, or that around what a trial's comments gave. */
const perComment = (end: End, measured: Measured | null): ((comment: EntryComment) => number) => {
  const found = measured?.withComments?.findings;
  return (comment) => (found == null ? findingsByLength(comment, end) : found * findingsByLength(comment, 'measured') * AROUND_TRIAL_COMMENTS[end]);
};

const costOf = (all: Sizes[], price: Price): number =>
  all.reduce((sum, s) => sum + s.inputTokens * price.prompt + s.outputTokens * price.completion, 0) / 1_000_000 + all.length * (price.perRequest ?? 0);

/** The letters repeated, for a text nobody has written yet: what it costs depends on its script. */
const filled = (letters: string, length: number): string => letters.repeat(Math.ceil(length / letters.length)).slice(0, length);

/**
 * A made-up finding of a post: its own words, and a translation and values in letters of the answer's
 * language. Two findings share a value: the 635 of the real question had 342 names. All
 * comments under a post are by one commenter, because the writer is told only of those in several groups.
 */
function assumedFinding(snapshot: QuestionSnapshot): (post: ReaderPost, place: number, comment?: EntryComment) => Omit<Evidence, 'number'> {
  const { columns, language, question } = asking(snapshot);
  const usual = Object.values(LANGUAGES).find((l) => l.label === language)?.endonym ?? (question.trim() || 'a');
  return (post, place, comment) => {
    const said = comment?.text ?? post.text;
    const letters = language.endsWith(POSTS_OWN) ? said.trim() || 'a' : usual;
    const quote = said.slice(0, QUOTE_CHARS);
    return {
      ...(comment ? { comment: { msgId: comment.msgId, by: 'commenter' as const, commenter: 1, voice: 1, side: comment.side } } : {}),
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
function* assumedEvidence(snapshot: QuestionSnapshot, posts: ReaderPost[], each: number, eachComment: (comment: EntryComment) => number): Turns<Evidence[]> {
  const count = assumedCount(posts.length, each);
  const assumed = assumedFinding(snapshot);
  const ofPosts: Evidence[] = [];
  for (let i = 0; i < count; i++) {
    ofPosts.push({ number: i + 1, ...assumed(posts[Math.floor((i * posts.length) / count)]!, i) });
    yield;
  }
  if (!snapshot.comments) return ofPosts;
  const comments = (yield* eachOf(entriesFor(snapshot, posts), (entry) => askedOf(entry).map((comment) => ({ entry, comment })))).flat();
  // Spread by what each comment is taken to give, so that the long ones have more of them.
  const sums: number[] = [];
  for (const { comment } of comments) {
    sums.push((sums.at(-1) ?? 0) + eachComment(comment));
    yield;
  }
  const total = sums.at(-1) ?? 0;
  const more = assumedCount(comments.length, total / comments.length);
  let at = 0;
  const ofComments: Evidence[] = [];
  for (let i = 0; i < more; i++) {
    while (at < sums.length - 1 && sums[at]! <= (i * total) / more) at++;
    const { entry, comment } = comments[at]!;
    ofComments.push({ number: count + i + 1, ...assumed(entry, i, comment) });
    yield;
  }
  return [...ofPosts, ...ofComments];
}

/** Of this many findings, one set of two is assumed to say the same and so to be checked: real ones had one in 11. */
const CHECKED_EVERY = 10;

/** The requests that check groups, for groups made up of neighbours. */
function* assumedChecks(from: Material): Turns<Request[]> {
  const groups = from.findings.flatMap((f, i) => {
    const next = from.findings[i + 1];
    return i % CHECKED_EVERY === 0 && next ? [{ text: saidIn(f), findings: [f.number, next.number] }] : [];
  });
  return (yield* checkSteps(from, groups)).map((r) => r.request);
}

function commentsOf({ comments }: QuestionSnapshot): Pick<Material, 'comments'> {
  if (!comments) return {};
  const sides = comments.sidesByPost && countSides(Object.values(comments.sidesByPost).flatMap(sidesOfLetters));
  return { comments: { ...comments, onlyOf: comments.only?.of, sides } };
}

/** All requests that the reconciler is expected to send for these findings; a check only where some may be put together. */
export const expectedRequests = (...of: Parameters<typeof expecting>): Request[] => atOnce(expecting(...of));

function* expecting(snapshot: QuestionSnapshot, findings: Evidence[], read: number, origins?: OriginMaterial): Turns<Request[]> {
  if (findings.length === 0) return [];
  const from: Material = { asking: asking(snapshot), findings, read, settings: reconcilerSettings(snapshot), ...commentsOf(snapshot), origins };
  const unchecked = yield* atMostSteps(from);
  return unchecked.some((r) => r.stage === 'group' || r.stage === 'merge') ? [...unchecked, ...(yield* assumedChecks(from))] : unchecked;
}

/** The reconciler's requests for the assumed findings, if no two of them say the same. */
export function answerRequests(snapshot: QuestionSnapshot, posts: ReaderPost[], each: number = FINDINGS_PER_POST.low): Request[] {
  const findings = atOnce(assumedEvidence(snapshot, posts, each, perComment('low', null)));
  return findings.length === 0 ? [] : requestsAtMost({ asking: asking(snapshot), findings, read: posts.length, settings: reconcilerSettings(snapshot), ...commentsOf(snapshot), origins: materialOf(snapshot, posts) });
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
  const thinking = snapshot.comments && end === 'low' ? 0 : reconcilerThinking(stage, valueOf(snapshot.reconciler.reasoningEffort) ?? null)[end];
  const set = must(valueOf(snapshot.reconciler.maxTokens));
  const limit = stage === 'check' ? Math.min(set, CHECK_MAX_TOKENS) : set;
  return { inputTokens: chatTokens(system) + chatTokens(user), outputTokens: Math.min(limit, thinking + written[stage]) };
}

/** What each of these requests would be given and write. */
const answerSizesOf = (...of: Parameters<typeof sizing>): Answered[] => atOnce(sizing(...of));

function* sizing(requests: Request[], findings: number, snapshot: QuestionSnapshot, end: End): Turns<Answered[]> {
  const grouped = findings / Math.max(1, requests.filter((r) => r.stage === 'group').length);
  return yield* eachOf(requests, (r) => ({ stage: r.stage, size: answerSize(r, findings, grouped, snapshot, end) }));
}

/** The prices that count the tokens of this question's requests on the subscription. */
const tokenPrices = ({ models }: QuestionSnapshot): Prices => ({ reader: tokenPrice(must(valueOf(models.reader))), reconciler: tokenPrice(must(valueOf(models.reconciler))) });

/** What asking the reconciler about these findings costs; nothing without a finding, unknown without a price. */
export function answerCost(snapshot: QuestionSnapshot, findings: Evidence[], read: number, price: Price | null, origins?: OriginMaterial): CostRange {
  if (findings.length === 0) return { costUsd: 0, costHighUsd: 0 };
  return requestsCost(snapshot, expectedRequests(snapshot, findings, read, origins), findings.length, price);
}

/** What just these requests cost, at the low and the high end. */
export function requestsCost(snapshot: QuestionSnapshot, requests: Request[], findings: number, price: Price | null): CostRange {
  const sizes = { low: answerSizesOf(requests, findings, snapshot, 'low'), high: answerSizesOf(requests, findings, snapshot, 'high') };
  const range = (at: Price | null): CostRange => ({
    costUsd: at && costOf(sizes.low.map((a) => a.size), at),
    costHighUsd: at && costOf(sizes.high.map((a) => a.size), at),
  });
  return withTokens(range(price), range(tokenPrices(snapshot).reconciler));
}

interface Prices {
  reader: Price | null;
  reconciler: Price | null;
}

export async function pricesOf(models: { reader?: string; reconciler?: string }): Promise<Prices> {
  const [reader, reconciler] = await Promise.all([
    priceOf(models.reader ?? modelOf('reader'), 'chat'),
    priceOf(models.reconciler ?? modelOf('reconciler'), 'chat'),
  ]);
  return { reader, reconciler };
}

/** How long these requests take, `parallel` of them at a time. */
function secondsOf(all: Sizes[], { wait, speed }: typeof READER, parallel: number): number {
  const each = all.reduce((n, s) => n + wait + s.outputTokens / speed, 0) / Math.max(1, all.length);
  return Math.ceil(all.length / parallel) * each;
}

interface Answered {
  stage: Stage;
  size: Sizes;
}

/** What the reconciler would get and write. */
function* answerSizesAt(snapshot: QuestionSnapshot, posts: ReaderPost[], end: End, measured: Measured | null): Turns<Answered[]> {
  const findings = yield* assumedEvidence(snapshot, posts, perPost(end, measured), perComment(end, measured));
  const origins = materialOf(snapshot, posts);
  yield;
  return yield* sizing(yield* expecting(snapshot, findings, posts.length, origins), findings.length, snapshot, end);
}

type AnswerSizes = Record<End, Answered[]>;

function* answerSizes(snapshot: QuestionSnapshot, posts: ReaderPost[], measured: Measured | null): Turns<AnswerSizes> {
  return { low: yield* answerSizesAt(snapshot, posts, 'low', measured), high: yield* answerSizesAt(snapshot, posts, 'high', measured) };
}

/**
 * The snapshot without what is typed, the question and the columns' descriptions, so that its sizes
 * stay the same while somebody types; `typed` adds their letters to each request. A question in its
 * own language is filled in by its first letters, which stay while it is being written.
 */
function withoutTyped(snapshot: QuestionSnapshot): { blank: QuestionSnapshot; typed: (made: AnswerSizes) => AnswerSizes } {
  const { question, columns, language } = asking(snapshot);
  const endonym = Object.values(LANGUAGES).some((l) => l.label === language);
  const sample = endonym ? '' : question.trim().slice(0, 30);
  const blank: QuestionSnapshot = {
    ...snapshot,
    // Where the question came from changes no request.
    prompt: undefined,
    question: recorded(sample),
    columns: recorded(columns.map((c) => ({ ...c, description: '' }))),
  };
  const letters = chatTokens(question) - chatTokens(sample) + columns.reduce((n, c) => n + chatTokens(c.description), 0);
  const whole = (all: Answered[]) => all.map(({ stage, size }) => ({ stage, size: { ...size, inputTokens: size.inputTokens + letters } }));
  return { blank, typed: (made) => ({ low: whole(made.low), high: whole(made.high) }) };
}

/** Of each kept selection the sizes by the snapshot they were made for, the last one: they go when it goes. */
const sizesOf = new WeakMap<KeptSelection, Kept<Promise<AnswerSizes>>>();

/** What the reconciler would get and write, kept from one pause in typing to the next. */
export async function keptAnswerSizes(kept: KeptSelection, snapshot: QuestionSnapshot, measured: Measured | null = null): Promise<AnswerSizes> {
  const { blank, typed } = withoutTyped(snapshot);
  const key = JSON.stringify([blank, measured?.findingsPerPost, measured?.withComments?.findings]);
  let sizes = sizesOf.get(kept);
  if (!sizes) sizesOf.set(kept, (sizes = new Kept(1)));
  return typed(await shared(sizes, key, () => inTurns(answerSizes(blank, amongAsked(blank, kept.posts), measured))));
}

/**
 * The estimate for these posts, readers and answer together. `parts` are the readers' requests, which
 * are fewer where only missing parts are read (#109); the answer is always written from all posts.
 * `measured` is what a trial of this question found.
 */
export const estimateOf = (...of: Parameters<typeof estimating>): QuestionEstimate => atOnce(estimating(...of));

export function* estimating(
  snapshot: QuestionSnapshot,
  posts: ReaderPost[],
  prices: Prices,
  {
    parts: givenParts,
    measured = null,
    answer: givenAnswer,
    // How many requests run at once; read by whoever waits before this is done.
    concurrency = getConfig().llm.maxConcurrency,
  }: { parts?: ReaderPost[][]; answer?: AnswerSizes; measured?: Measured | null; concurrency?: number } = {},
): Turns<QuestionEstimate> {
  // Not as defaults of the parameters: those would be worked out in one go, before anything could yield.
  const parts = givenParts ?? (yield* partsInSteps(snapshot, posts));
  const answer = givenAnswer ?? (yield* answerSizes(snapshot, posts, measured));
  const readers = yield* readerSizes(snapshot, parts, measured);
  const unpriced = [
    ...(prices.reader ? [] : [must(valueOf(snapshot.models.reader))]),
    ...(prices.reconciler ? [] : [must(valueOf(snapshot.models.reconciler))]),
  ];
  const cost = (end: End, { reader, reconciler }: Prices) =>
    parts.length === 0 ? 0 : reader && reconciler ? costOf(readers[end], reader) + costOf(answer[end].map((a) => a.size), reconciler) : null;
  const range = (at: Prices): CostRange => ({ costUsd: cost('low', at), costHighUsd: cost('high', at) });
  const comments = snapshot.comments ? entriesFor(snapshot, posts).flatMap(askedOf) : [];
  const assumed = (end: End) =>
    assumedCount(posts.length, perPost(end, measured)) + assumedCount(comments.length, sum(comments.map(perComment(end, measured))) / comments.length);
  const parallel = Math.max(1, concurrency);
  // Each of these steps waits for the one before.
  const steps: Stage[][] = [['group', 'names'], ['merge'], ['check'], ['write']];
  const seconds = (end: End) =>
    secondsOf(readers[end], READER, readersAtOnce(concurrency)) +
    steps.reduce((n, stages) => n + secondsOf(answer[end].filter((a) => stages.includes(a.stage)).map((a) => a.size), RECONCILER, parallel), 0);
  return {
    posts: posts.length,
    parts: parts.length,
    ...withTokens(range(prices), range(tokenPrices(snapshot))),
    unpriced: parts.length === 0 ? [] : [...new Set(unpriced)],
    assumedFindings: assumed('low'),
    assumedFindingsHigh: assumed('high'),
    ...(snapshot.comments ? { comments: { read: snapshot.comments.read, posts: snapshot.comments.postsWithComments } } : {}),
    fromTrial: measured !== null,
    // One time, not a range: the middle of the two by their ratio, for they are several times apart.
    seconds: Math.ceil(Math.sqrt(seconds('low') * seconds('high'))),
  };
}

/**
 * What a question costs of which some findings are there already (#161): the readers of `posts` alone, in
 * these parts, and the answer from the known findings with those the readers are assumed to add. `of` are
 * all posts of the question, those of the known findings among them.
 */
export const costWithKnown = (...of: Parameters<typeof costingWithKnown>): Promise<CostRange> => inTurns(costingWithKnown(...of));

function* costingWithKnown(
  snapshot: QuestionSnapshot,
  { known, posts, parts: givenParts, of }: { known: Evidence[]; posts: ReaderPost[]; parts?: ReaderPost[][]; of: ReaderPost[] },
  prices: Prices,
): Turns<CostRange> {
  const parts = givenParts ?? (yield* partsInSteps(snapshot, posts));
  const readers = yield* readerSizes(snapshot, parts, null);
  function* sizesAt(end: End): Turns<Sizes[] | null> {
    const findings = [...known, ...(yield* assumedEvidence(snapshot, posts, perPost(end, null), perComment(end, null)))].map((f, i) => ({ ...f, number: i + 1 }));
    if (findings.length === 0) return null;
    return (yield* sizing(yield* expecting(snapshot, findings, of.length, materialOf(snapshot, of)), findings.length, snapshot, end)).map((a) => a.size);
  }
  const answers = { low: yield* sizesAt('low'), high: yield* sizesAt('high') };
  const cost = (end: End, { reader, reconciler }: Prices): number | null => {
    const reading = parts.length === 0 ? 0 : reader && costOf(readers[end], reader);
    const answer = answers[end];
    const answering = answer === null ? 0 : reconciler && costOf(answer, reconciler);
    return reading === null || answering === null ? null : reading + answering;
  };
  const range = (at: Prices): CostRange => ({ costUsd: cost('low', at), costHighUsd: cost('high', at) });
  return withTokens(range(prices), range(tokenPrices(snapshot)));
}

/** What a trial of these drawn posts costs: its readers alone, with no written answer. */
export function trialEstimateOf(snapshot: QuestionSnapshot, drawn: ReaderPost[], price: Price | null): CostRange & { posts: number } {
  if (drawn.length === 0) return { posts: 0, costUsd: 0, costHighUsd: 0 };
  const readers = atOnce(readerSizes(snapshot, questionParts(snapshot, drawn), null));
  const range = (at: Price | null) => ({ costUsd: at && costOf(readers.low, at), costHighUsd: at && costOf(readers.high, at) });
  return withTokens({ posts: drawn.length, ...range(price) }, range(tokenPrices(snapshot).reader));
}

function withoutComments(snapshot: QuestionSnapshot): QuestionSnapshot {
  const rest: QuestionSnapshot = { ...snapshot, version: 3 };
  delete rest.comments;
  return rest;
}

/** Of the posts the question would read with the comments of all of them, those that have some of the set. */
function commentedOf(all: ReaderPost[], { only, comments }: QuestionSnapshot): { posts: number; of: number } {
  const { offered, asked } = chosenPosts({ only, commentedIn: comments!.setId }, all);
  return { posts: asked.length, of: offered.length };
}

const rangeOf = ({ costUsd, costHighUsd, tokens, tokensHigh }: QuestionEstimate): CostRange => ({ costUsd, costHighUsd, ...(tokensHigh ? { tokens, tokensHigh } : {}) });

/**
 * The price the form of a question shows. What is read of the database and the config is read before
 * the first wait, at the moment the snapshot was made; the rest is worked out in turns.
 */
export async function estimateQuestion(selectionId: Id, kept: KeptSelection, snapshot: QuestionSnapshot, prices: Prices, draw: number): Promise<QuestionEstimate> {
  const posts = amongAsked(snapshot, kept.posts);
  const concurrency = getConfig().llm.maxConcurrency;
  const measured = measuredByTrial(selectionId, snapshot);
  // Where only the posts with comments are read, the same posts without them are no question to be had.
  const plain = snapshot.comments && !snapshot.comments.only ? withoutComments(snapshot) : null;
  const measuredPlain = plain ? measuredByTrial(selectionId, plain) : null;
  const mixing = mixingOf(selectionId);
  const commented = snapshot.comments && commentedOf(kept.posts, snapshot);
  // What the same question costs without the comments, so that the difference is seen before the start.
  const without = plain && (await inTurns(estimating(plain, posts, prices, { measured: measuredPlain, concurrency })));
  const answer = await keptAnswerSizes(kept, snapshot, measured);
  const estimate = await inTurns(estimating(snapshot, posts, prices, { measured, answer, concurrency }));
  const drawn = await inTurns(drawing(posts, draw, mixing));
  return {
    ...(without ? { without: rangeOf(without) } : {}),
    ...(commented ? { commented } : {}),
    ...estimate,
    trial: trialEstimateOf(snapshot, drawn, prices.reader),
  };
}
