import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { commentsApp } from '../helpers/commentsApp.js';
import { seedSelection } from '../helpers/commentedSelection.js';
import { fakeGateway } from '../helpers/fakeGateway.js';
import type { CommentSpec } from '../helpers/fake-comments-telegram.js';
import type { QuestionEstimate } from '../../src/shared/questionForm.js';
import { appOf } from '../helpers/appOf.js';

/** What a question with comments is said to cost (#125): by the comments' number and lengths, and after a trial. */

interface SentPost {
  post: number;
  read_before?: true;
  text: string;
  comments?: { comment: number; context?: true; text: string }[];
}

/** A reader that finds this much, thinks this share of what it is given, and is charged and cut off by it. */
interface Charged {
  perPost: number;
  /** Of a comment under 100 letters, up to 400, and above. */
  perComment: [number, number, number];
  thinking: number;
}
const reader = vi.hoisted(() => ({
  charged: null as Charged | null,
  answer: (_charged: Charged, _request: { system: string; user: string; maxTokens: number }): object => ({}),
}));

/** The reader notes one finding of every post and comment it is asked about, or what `reader.charged` says. */
vi.mock('../../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: { model: string; system: string; user: string; maxTokens: number }) => {
    if (reader.charged) return { model: request.model, ...reader.answer(reader.charged, request) };
    const { posts } = JSON.parse(request.user) as { posts: SentPost[] };
    const findings = posts.flatMap((p) => [
      ...(p.read_before ? [] : [{ post: p.post, quote: p.text, translation: 'P', values: {} }]),
      ...(p.comments ?? []).filter((c) => !c.context).map((c) => ({ post: p.post, comment: c.comment, quote: c.text, translation: 'C', values: {} })),
    ]);
    return { model: request.model, text: JSON.stringify({ findings }), usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 } };
  }),
}));

let chatTokens: (text: string) => number;
let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
    const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    return appOf(registerRuns, registerQuestionForm, registerTrials, registerComments);
  }, { llm: { maxConcurrency: 4 } });
  gateway.install();
  ({ chatTokens } = await import('../../src/server/questions/assumed.js'));
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
beforeEach(() => void (reader.charged = null));
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

const LATIN = 'the pier is closed again. ';
const PERSIAN = 'اسکله دوباره بسته است و ';
let next = 0;
/** A comment of this many letters, invented. */
const letters = (length: number, i: number, words = LATIN): string => `${i} ${words.repeat(Math.ceil(length / words.length) + 1)}`.slice(0, length);

/** Posts with a fetched set; the lengths of each post's comments are given. */
async function commented(lengths: number[][], { words = LATIN, postLength }: { words?: string; postLength?: number } = {}) {
  const n = ++next;
  const made = await seedSelection(t.fake, [
    {
      username: `egret${n}`,
      tgId: `${900 + n}`,
      posts: lengths.map((of, p) => {
        const comments = of.map((length, i): CommentSpec => ({ sender: 'person', who: i % 7, text: letters(length, i, words) }));
        return { msgId: p + 1, comments: comments.length || ('none' as const), ...(comments.length ? { thread: { comments, size: comments.length } } : {}), text: postLength ? letters(postLength, p, words) : `Post ${p + 1} says the pier is closed.` };
      }),
    },
  ]);
  const { setId } = await t.fetchComments(made.selectionId, { perPost: 1000, total: 5000 });
  return { ...made, setId };
}

const PRICES = { reader: { prompt: 0.1, completion: 0.4 }, reconciler: { prompt: 0.3, completion: 1.2 } };

/** The estimate with and without the comments, and that of a trial of all the posts. */
async function estimateOfSet({ selectionId, projectId, setId }: { selectionId: string; projectId: string; setId: string }) {
  const db = await import('../../src/server/db.js');
  const { estimateOf, trialEstimateOf } = await import('../../src/server/questions/estimate.js');
  const { snapshotFor } = await import('../../src/server/questions/snapshotFor.js');
  const { postsAsked } = await import('../../src/server/questions/posts.js');
  const { entriesFor } = await import('../../src/server/questions/task.js');
  const asked = { question: 'What about the pier?', columns: [] };
  const project = db.getProject(projectId)!;
  const snapshot = snapshotFor({ ...asked, comments: { set: setId } }, project, selectionId);
  const plain = snapshotFor(asked, project, selectionId);
  const posts = postsAsked(snapshot, selectionId);
  expect(entriesFor(snapshot, posts).length).toBeGreaterThan(0);
  return {
    with: estimateOf(snapshot, posts, PRICES),
    without: estimateOf(plain, posts, PRICES),
    trial: trialEstimateOf(snapshot, posts, PRICES.reader),
  };
}

const estimateFor = async (lengths: number[][]) => estimateOfSet(await commented(lengths));

/** The findings that the comments are taken to give. */
const ofComments = (e: { with: QuestionEstimate; without: QuestionEstimate }) => ({
  low: e.with.assumedFindings - e.without.assumedFindings,
  high: e.with.assumedFindingsHigh - e.without.assumedFindingsHigh,
});

describe('the findings assumed for comments', () => {
  it('hold what a real run of 74 comments under 3 posts gave, in its trial and in the question', async () => {
    // 45 short, 21 middle and 8 long: by 0.9, 1.2 and 3.9 findings each they give 97.
    const all = [...Array<number>(45).fill(40), ...Array<number>(21).fill(220), ...Array<number>(8).fill(700)];
    const lengths = [all.filter((_, i) => i % 3 === 0), all.filter((_, i) => i % 3 === 1), all.filter((_, i) => i % 3 === 2)];
    const { low, high } = ofComments(await estimateFor(lengths));
    // Well inside: the trial's 68 and the question's 97.
    expect(low).toBeLessThanOrEqual(68 / 1.4);
    expect(high).toBeGreaterThanOrEqual(97 * 1.5);
  });

  it('grow with the length of a comment, and so does every end of the price', async () => {
    const seen: Awaited<ReturnType<typeof estimateFor>>[] = [];
    for (const length of [5, 99, 100, 400, 401]) seen.push(await estimateFor([Array<number>(30).fill(length), Array<number>(12).fill(length)]));
    expect(ofComments(seen[0]!).high).toBeLessThan(ofComments(seen[3]!).high);
    expect(ofComments(seen[3]!).high).toBeLessThan(ofComments(seen[4]!).high);
    expectNeverCheaper(seen);
  });

  it('grow with the number of comments, and so does every end of the price', async () => {
    const seen: Awaited<ReturnType<typeof estimateFor>>[] = [];
    for (const n of [1, 7, 40, 41, 100, 101, 260]) seen.push(await estimateFor([Array.from({ length: n }, (_, i) => 20 + ((i * 97) % 600)), [30, 30]]));
    expectNeverCheaper(seen);
  });
});

/**
 * Each estimate costs at least what the one before does, and no low end is above its high end. That holds
 * where no answer is taken to be cut off. Where some are, more or longer comments can make smaller
 * parts whose answers fit, and then the readers really are charged less.
 */
function expectNeverCheaper(seen: Awaited<ReturnType<typeof estimateFor>>[]) {
  for (const [i, e] of seen.entries()) {
    expect(e.with.costUsd!).toBeLessThanOrEqual(e.with.costHighUsd!);
    expect(e.trial.costUsd!).toBeLessThanOrEqual(e.trial.costHighUsd!);
    expect(e.with.assumedFindings).toBeLessThanOrEqual(e.with.assumedFindingsHigh);
    const before = seen[i - 1];
    if (!before) continue;
    for (const end of ['costUsd', 'costHighUsd'] as const) {
      expect(e.with[end]!).toBeGreaterThanOrEqual(before.with[end]!);
      expect(e.trial[end]!).toBeGreaterThanOrEqual(before.trial[end]!);
    }
    for (const end of ['assumedFindings', 'assumedFindingsHigh'] as const) expect(e.with[end]).toBeGreaterThanOrEqual(before.with[end]);
  }
}

/** What the readers of a question are charged, cut-off answers and those asked again included. */
reader.answer = ({ perPost, perComment, thinking }, { system, user, maxTokens }) => {
  const { posts } = JSON.parse(user) as { posts: SentPost[] };
  const columns = [...user.matchAll(/"name":"([^"]+)"/g)].map((m) => m[1]!);
  const values = Object.fromEntries(columns.map((c) => [c, 'closed again since the winter 1']));
  /** The same comment gives as many findings in a half as in the whole: its number says how many. */
  const found = (text: string, each: number) => {
    const i = parseInt(text);
    return Array.from({ length: Math.floor(each * (i + 1)) - Math.floor(each * i) }, (_, k) => ({ quote: text.split(' ').slice(k).join(' ').slice(0, 150).replace(/ \S*$/, ''), translation: LATIN.repeat(6).slice(0, Math.min(150, text.length)), values }));
  };
  const findings = posts.flatMap((p) => [
    ...(p.read_before ? [] : found(p.text, perPost)).map((f) => ({ post: p.post, ...f })),
    ...(p.comments ?? []).flatMap((c) => (c.context ? [] : found(c.text, perComment[c.text.length < 100 ? 0 : c.text.length <= 400 ? 1 : 2]).map((f) => ({ post: p.post, comment: c.comment, ...f })))),
  ]);
  const text = JSON.stringify({ findings });
  const inputTokens = chatTokens(system) + chatTokens(user);
  const written = Math.round(thinking * inputTokens + chatTokens(text));
  const usage = { inputTokens, outputTokens: Math.min(maxTokens, written), costUsd: 0 };
  return written > maxTokens ? { text: '{"findings":[', usage, cutOff: { maxTokens } } : { text, usage };
};

/** The thinking is that of the reading that thought most, of four. */
const MEASURED: Charged = { perPost: 2.2, perComment: [0.9, 1.2, 3.9], thinking: 0.43 };
/** The most that the estimate assumes. */
const MOST: Charged = { perPost: 3.5, perComment: [1.8, 2.4, 6], thinking: 0.65 };
const COLUMNS = ['aimed at', 'target', 'argument'].map((name) => ({ name, description: '', type: 'text' as const, values: [] }));
/** The readers alone: what the answer costs is another estimate's. */
const READERS_ONLY = { reader: PRICES.reader, reconciler: { prompt: 0, completion: 0 } };

/** A question with columns, and what its readers are charged when they read as `charged` says. */
async function readersOf(made: Awaited<ReturnType<typeof commented>>) {
  const db = await import('../../src/server/db.js');
  const { snapshotFor } = await import('../../src/server/questions/snapshotFor.js');
  const { postsAsked } = await import('../../src/server/questions/posts.js');
  const { questionParts, questionTask } = await import('../../src/server/questions/task.js');
  const { readParts } = await import('../../src/server/readers/read.js');
  const asked = { question: 'Who?', columns: COLUMNS, comments: { set: made.setId } };
  const snapshot = snapshotFor(asked, db.getProject(made.projectId)!, made.selectionId);
  const posts = postsAsked(snapshot, made.selectionId);
  const charge = async (charged: Charged) => {
    reader.charged = charged;
    let costUsd = 0;
    let cutOff = 0;
    await readParts(questionParts(snapshot, posts), { ...questionTask(snapshot), check: () => ({ ok: true, rows: [] }) }, 4, {
      cancelled: () => false,
      sentAgain: () => undefined,
      cutOff: () => void cutOff++,
      charge: (u) => void (costUsd += (u.inputTokens * PRICES.reader.prompt + u.outputTokens * PRICES.reader.completion) / 1_000_000),
    });
    return { costUsd, cutOff };
  };
  return { asked, snapshot, posts, charge };
}

describe('the price of the readers', () => {
  const long = (n: number) => Array<number>(n).fill(401);
  it.each([
    ['long comments', [long(25), long(25), long(24)], LATIN],
    ['long comments in Persian', [long(25), long(25), long(24)], PERSIAN],
    ['short and long comments in Persian', [0, 1, 2].map(() => Array.from({ length: 33 }, (_, i) => (i % 3 === 0 ? 700 : 95))), PERSIAN],
    // An entry can't be halved: it is asked once more with double the room.
    ['many comments under a single post in Persian', [Array<number>(40).fill(120)], PERSIAN],
  ])('holds where answers are cut off and asked again: %s', async (_, lengths, words) => {
    const { trialEstimateOf } = await import('../../src/server/questions/estimate.js');
    const { snapshot, posts, charge } = await readersOf(await commented(lengths, { words }));
    const shown = trialEstimateOf(snapshot, posts, PRICES.reader);
    const most = await charge(MOST);
    expect(most.cutOff).toBeGreaterThan(0);
    // The made-up findings are a little longer or shorter than the estimate's, and the estimate leaves some room for more thinking.
    expect(shown.costHighUsd! / most.costUsd).toBeGreaterThan(0.98);
    expect(shown.costHighUsd! / most.costUsd).toBeLessThan(1.2);
    const measured = await charge(MEASURED);
    expect(measured.costUsd).toBeGreaterThan(shown.costUsd!);
    expect(measured.costUsd).toBeLessThan(shown.costHighUsd!);
  });

  const none = (n: number) => Array.from({ length: n }, () => [] as number[]);
  it.each([
    ['its comments are short and few of the long posts have any', [Array<number>(60).fill(20), ...none(59)], 3000, (has: (post: number) => boolean) => has(1)],
    ['it read none of the comments', [Array<number>(150).fill(700), ...none(39)], 60, (has: (post: number) => boolean) => !has(1)],
    ['it read the short comments, and the long ones are under another post', [Array<number>(120).fill(30), Array<number>(120).fill(700), ...none(38)], 200, (has: (post: number) => boolean) => has(1) && !has(2)],
  ])('holds after a trial where %s', async (_, lengths, postLength, wanted) => {
    const { estimateOf, estimateQuestion } = await import('../../src/server/questions/estimate.js');
    const { drawPosts } = await import('../../src/server/questions/draw.js');
    const { keptPosts } = await import('../../src/server/questions/posts.js');
    const made = await commented(lengths, { postLength });
    const { asked, snapshot, posts, charge } = await readersOf(made);
    let draw = 0;
    while (!wanted((msgId) => drawPosts(posts, draw).some((p) => p.msgId === msgId))) draw++;
    const before = estimateOf(snapshot, posts, READERS_ONLY);
    reader.charged = MEASURED;
    const { body } = await t.json('POST', `/api/selections/${made.selectionId}/trials`, { ...asked, draw });
    expect((await t.ended(body.runId)).status).toBe('done');
    const after = await estimateQuestion(made.selectionId, await keptPosts(made.selectionId), snapshot, READERS_ONLY, draw);
    expect(after.fromTrial).toBe(true);
    const { costUsd } = await charge(MEASURED);
    expect(costUsd).toBeGreaterThan(after.costUsd!);
    expect(costUsd).toBeLessThan(after.costHighUsd!);
    expect(after.costHighUsd! / after.costUsd!).toBeLessThan(before.costHighUsd! / before.costUsd!);
  });
});

describe('what one set of 74 comments under 3 posts really cost', () => {
  // The same question four times, twice as a trial: what was charged, in USD.
  const TRIALS = [0.0076, 0.0118];
  const QUESTIONS = [0.0314, 0.049];
  /**
   * The list prices in USD for a million tokens, worked out from what the form showed then (trial 0.0029
   * to 0.0071, question 0.0245 to 0.0845) and the tokens that the estimate of then gives for the comments
   * below. The writer was charged as listed, the reader about 0.12 and 0.51: its providers differ.
   */
  const LISTED = { reader: { prompt: 0.092, completion: 0.33 }, reconciler: { prompt: 0.85, completion: 3.0 } };
  const RUSSIAN = 'причал снова закрыт. ';

  it('is inside what is shown, before and after a trial', async () => {
    const { SUPPLIED } = await import('../../src/server/questions/supplied.js');
    const { estimateQuestion } = await import('../../src/server/questions/estimate.js');
    const { snapshotFor } = await import('../../src/server/questions/snapshotFor.js');
    const { keptPosts } = await import('../../src/server/questions/posts.js');
    const { parseQuestion } = await import('../../src/server/questions/request.js');
    const db = await import('../../src/server/db.js');
    // Invented, with lengths that make three parts of about as many tokens as the real ones.
    const all = [...Array<number>(45).fill(50), ...Array<number>(21).fill(250), ...Array<number>(8).fill(1200)];
    const made = await commented([0, 1, 2].map((k) => all.filter((_, i) => i % 3 === k)), { words: RUSSIAN, postLength: 2000 });
    const { question, columns, instructions } = SUPPLIED.find((s) => s.id === 'reaction')!.values;
    const asked = { question, columns, instructions, language: 'en' as const, comments: { set: made.setId } };
    const parsed = parseQuestion(asked);
    if (!parsed.ok) throw new Error(parsed.error);
    const snapshot = snapshotFor(parsed.question, db.getProject(made.projectId)!, made.selectionId);

    const before = await estimateQuestion(made.selectionId, await keptPosts(made.selectionId), snapshot, LISTED, 0);
    expect(before.parts).toBe(3);
    expect(before.trial!.costUsd!).toBeLessThan(Math.min(...TRIALS));
    expect(before.trial!.costHighUsd!).toBeGreaterThan(1.15 * Math.max(...TRIALS));
    expect(before.costUsd!).toBeLessThan(Math.min(...QUESTIONS));
    expect(before.costHighUsd!).toBeGreaterThan(1.15 * Math.max(...QUESTIONS));

    // A trial like the first: 68 findings of comments, none of a post, and hardly any thinking.
    reader.charged = { perPost: 0, perComment: [0.63, 0.84, 2.73], thinking: 0.04 };
    const { body } = await t.json('POST', `/api/selections/${made.selectionId}/trials`, { ...asked, draw: 0 });
    expect((await t.ended(body.runId)).status).toBe('done');
    const after = await estimateQuestion(made.selectionId, await keptPosts(made.selectionId), snapshot, LISTED, 0);
    expect(after.fromTrial).toBe(true);
    // The questions found 97 and 87.
    expect(after.assumedFindings).toBeLessThan(87);
    expect(after.assumedFindingsHigh).toBeGreaterThan(97);
    expect(after.costUsd!).toBeLessThan(Math.min(...QUESTIONS));
    expect(after.costHighUsd!).toBeGreaterThan(1.15 * Math.max(...QUESTIONS));
    expect(after.costHighUsd! / after.costUsd!).toBeLessThan(before.costHighUsd! / before.costUsd!);
  });
});

it('counts what the writer is told of the comments’ sides and of who says what', async () => {
  const { answerRequests } = await import('../../src/server/questions/estimate.js');
  const { snapshot, posts } = await readersOf(await commented([Array<number>(10).fill(50), [50, 50]]));
  const told = JSON.parse(answerRequests(snapshot, posts).at(-1)!.user);
  expect(told.commentSides).toMatchObject({ read: 12, noSide: 12 });
  const ofComments = told.groups.filter((g: { comments?: number }) => g.comments);
  for (const g of ofComments) expect(g).toMatchObject({ sides: { noSide: 1 } });
  // Only commenters who stand in several groups are listed, so the estimate takes them to do so.
  const listed = ofComments.filter((g: { saidBy?: object }) => g.saidBy);
  expect(listed.length).toBeGreaterThanOrEqual(ofComments.length - 1);
  expect(listed[0].saidBy).toEqual([{ underPost: 1, numbers: [1] }]);
});

describe('a trial of a question with comments', () => {
  const formEstimate = async (selectionId: string, setId: string) =>
    (await t.json<{ estimate: QuestionEstimate }>('POST', `/api/selections/${selectionId}/question-estimate`, { question: 'Who?', columns: [], draw: 1, comments: { set: setId } })).body.estimate;
  const tryIt = async (selectionId: string, setId: string) => {
    const { body } = await t.json('POST', `/api/selections/${selectionId}/trials`, { question: 'Who?', columns: [], draw: 1, comments: { set: setId } });
    expect((await t.ended(body.runId)).status).toBe('done');
  };
  const triedOn = async (lengths: number[][]) => {
    const made = await commented(lengths);
    const before = await formEstimate(made.selectionId, made.setId);
    await tryIt(made.selectionId, made.setId);
    return { before, after: await formEstimate(made.selectionId, made.setId) };
  };

  // The reader above finds one thing in every post and in every comment.
  it('narrows the comments from 30 comments on, however few the posts are', async () => {
    const { before, after } = await triedOn([Array<number>(20).fill(50), Array<number>(10).fill(50)]);
    expect(before.fromTrial).toBe(false);
    // The two posts stay as they were assumed: 0.7 and 3.5 each. The 30 comments give 0.65 to 1.6.
    expect(after).toMatchObject({ fromTrial: true, assumedFindingsHigh: 7 + 48 });
    expect(after.assumedFindingsHigh - after.assumedFindings).toBeLessThan(before.assumedFindingsHigh - before.assumedFindings);
  });

  it('costs more at most where the trial’s reader thought more than is assumed', async () => {
    const { listModels } = await import('../../src/server/llm.js');
    const { getConfig } = await import('../../src/server/config.js');
    const { readerModel, filterModel, reconcilerModel, writerModel } = getConfig().llm;
    const chat = [readerModel || filterModel, reconcilerModel || writerModel].map((id) => ({ id, name: id, promptPrice: 1, completionPrice: 4 }));
    vi.mocked(listModels).mockResolvedValue({ chat, decisions: [] } as never);
    try {
      const mostAfter = async (thinking: number) => {
        reader.charged = { perPost: 1, perComment: [1, 1, 1], thinking };
        const { after } = await triedOn([Array<number>(30).fill(50)]);
        return after.costHighUsd!;
      };
      // What is assumed is 0.65 or 0.9 of what the reader is given, by its effort.
      expect(await mostAfter(2)).toBeGreaterThan(await mostAfter(0.1));
    } finally {
      vi.mocked(listModels).mockResolvedValue({ chat: [], decisions: [] });
    }
  });

  it('still has a price where the trial found nothing in 30 comments', async () => {
    reader.charged = { perPost: 1, perComment: [0, 0, 0], thinking: 0 };
    const { after } = await triedOn([Array<number>(20).fill(50), Array<number>(10).fill(50)]);
    // The two posts as they were assumed, and one of all the comments: never none.
    expect(after).toMatchObject({ fromTrial: true, assumedFindings: 1 + 1, assumedFindingsHigh: 7 + 1 });
  });

  it('narrows nothing below 30 comments and 5 posts', async () => {
    const { before, after } = await triedOn([Array<number>(29).fill(50)]);
    expect(after).toEqual(before);
  });

  it('narrows the posts from 5 posts on and leaves few comments as assumed', async () => {
    const { after } = await triedOn([[50, 50, 50], [50], [], [], []]);
    // 5 posts by 0.75 to 1.35 of one each; 4 short comments by 0.4 to 1.8.
    expect(after).toMatchObject({ fromTrial: true, assumedFindings: 4 + 2, assumedFindingsHigh: 7 + 7 });
  });

  it('narrows both, each by its own findings', async () => {
    const { after } = await triedOn([Array<number>(32).fill(50), [], [], [], []]);
    expect(after).toMatchObject({ fromTrial: true, assumedFindings: 4 + 21, assumedFindingsHigh: 7 + 51 });
  });
});
