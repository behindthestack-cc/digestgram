import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import type { CommentSpec } from './helpers/fake-comments-telegram.js';
import type { QuestionEstimate } from '../src/shared/questionForm.js';

/** What a question with comments is said to cost (#125): by the comments' number and lengths, and after a trial. */

interface SentPost {
  post: number;
  read_before?: true;
  text: string;
  comments?: { comment: number; context?: true; text: string }[];
}

/** The reader notes one finding of every post and comment it is asked about. */
vi.mock('../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: { model: string; user: string }) => {
    const { posts } = JSON.parse(request.user) as { posts: SentPost[] };
    const findings = posts.flatMap((p) => [
      ...(p.read_before ? [] : [{ post: p.post, quote: p.text, translation: 'P', values: {} }]),
      ...(p.comments ?? []).filter((c) => !c.context).map((c) => ({ post: p.post, comment: c.comment, quote: c.text, translation: 'C', values: {} })),
    ]);
    return { model: request.model, text: JSON.stringify({ findings }), usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 } };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
beforeAll(async () => {
  t = await commentsApp({ llm: { maxConcurrency: 4 } });
  gateway.install();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

let next = 0;
/** A comment of this many letters, invented. */
const letters = (length: number, i: number): string => `${i} ${'the pier is closed again. '.repeat(Math.ceil(length / 26) + 1)}`.slice(0, length);

/** Posts with a fetched set; the lengths of each post's comments are given. */
async function commented(lengths: number[][]) {
  const n = ++next;
  const made = await seedSelection(t.fake, [
    {
      username: `egret${n}`,
      tgId: `${900 + n}`,
      posts: lengths.map((of, p) => {
        const comments = of.map((length, i): CommentSpec => ({ sender: 'person', who: i % 7, text: letters(length, i) }));
        return { msgId: p + 1, comments: comments.length || ('none' as const), ...(comments.length ? { thread: { comments, size: comments.length } } : {}), text: `Post ${p + 1} says the pier is closed.` };
      }),
    },
  ]);
  const { setId } = await t.fetchComments(made.selectionId, { perPost: 1000, total: 5000 });
  return { ...made, setId };
}

const PRICES = { reader: { prompt: 0.1, completion: 0.4 }, reconciler: { prompt: 0.3, completion: 1.2 } };

/** The estimate with and without the comments, and that of a trial of all the posts. */
async function estimateOfSet({ selectionId, projectId, setId }: { selectionId: string; projectId: string; setId: string }) {
  const db = await import('../src/server/db.js');
  const { estimateOf, trialEstimateOf } = await import('../src/server/questions/estimate.js');
  const { snapshotFor } = await import('../src/server/questions/snapshotFor.js');
  const { entriesFor, postsAsked } = await import('../src/server/questions/posts.js');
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
    for (const length of [5, 99, 100, 400, 401, 1500]) seen.push(await estimateFor([Array<number>(30).fill(length), Array<number>(12).fill(length)]));
    expect(ofComments(seen[0]!).high).toBeLessThan(ofComments(seen[3]!).high);
    expect(ofComments(seen[3]!).high).toBeLessThan(ofComments(seen[4]!).high);
    expectNeverCheaper(seen);
  });

  // Longer comments go into more and smaller parts, whose answers are cut off less often.
  it('cost no less where longer comments are split over more parts', async () => {
    const seen: Awaited<ReturnType<typeof estimateFor>>[] = [];
    for (const length of [450, 2000]) seen.push(await estimateFor([Array<number>(20).fill(length), []]));
    expectNeverCheaper(seen);
  });

  it('grow with the number of comments, and so does every end of the price', async () => {
    const seen: Awaited<ReturnType<typeof estimateFor>>[] = [];
    for (const n of [1, 7, 40, 41, 100, 101, 260]) seen.push(await estimateFor([Array.from({ length: n }, (_, i) => 20 + ((i * 97) % 600)), [30, 30]]));
    expectNeverCheaper(seen);
  });
});

/** Each estimate costs at least what the one before does, and no low end is above its high end. */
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
