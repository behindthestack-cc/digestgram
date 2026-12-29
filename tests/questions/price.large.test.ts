import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CombineWorld, SeedPost } from '../helpers/combineWorld.js';
import { longestBlock } from '../helpers/longestBlock.js';
import { key } from '../helpers/mergeWorld.js';
import { combineWorldInMemory, expectShortBlock } from '../helpers/shortBlock.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/** The price and the start of a question and of a trial on a large selection, on a file, while the server goes on answering (#170). */

const LIMIT_MS = 1000;
/**
 * A trial reads 20 posts, so its start waits for little but the selection's posts. Measured on
 * GitHub's machines with the database in memory (#97): before the fix the best of three starts was
 * at least 282 ms. Today's code passed at the first try on all 12 machines, at most 45 ms.
 */
const TRIAL_LIMIT_MS = 150;
const TRIAL_TRIES = 3;
/** A trial goes on after its answer; without a pause it would run into the next try's measurement. */
const TRIAL_PAUSE_MS = 1500;

let w: CombineWorld;
/** Two selections of the same posts, so that the first price of each reads them; the second has comments. */
const selections: Record<'plain' | 'commented', string> = { plain: '', commented: '' };
const COMMENTS = 'set_large';
/** A selection of its own for every try of a start, so that nothing of it was priced or read before. */
const starts: Record<'plain' | 'combined' | 'trial', string[]> = { plain: [], combined: [], trial: [] };

const posts: SeedPost[] = Array.from({ length: 15_000 }, (_, i) => ({
  channel: String(1 + (i % 40)),
  msgId: i,
  text: `Post ${i}. ${'The harbour council met again about the dredging plans and the budget. '.repeat(6)}`,
}));

/** 5,000 comments, five under every 15th post, as a finished set of the selection. */
function comment(selectionId: string, collectionId: string): void {
  const d = w.db.getDb();
  const rows = d.prepare('SELECT id, date FROM collection_posts WHERE collection_id = ? ORDER BY id').all(collectionId) as { id: number; date: number }[];
  d.exec('BEGIN');
  const number = d.prepare('INSERT INTO commenters (collection_id, hash, number) VALUES (?, ?, ?)');
  for (let n = 1; n <= 300; n++) number.run(collectionId, Buffer.from(`h${n}`), n);
  const who = d.prepare('SELECT id FROM commenters WHERE collection_id = ? ORDER BY number').all(collectionId) as { id: number }[];
  const settings = { version: 1, choose: 'newest', share: null, posts: 'all', most: null, marked: null, perPost: 100, total: 5000, hostileFrom: 0.5, sureFrom: 0.5, yesFrom: 0.5 };
  d.prepare("INSERT INTO comment_sets (id, selection_id, status, settings, created_at) VALUES (?, ?, 'finished', ?, ?)").run(COMMENTS, selectionId, JSON.stringify(settings), new Date().toISOString());
  const post = d.prepare('INSERT INTO comment_posts (set_id, post_id, position, state, number, total, whole) VALUES (?, ?, ?, ?, ?, ?, 1)');
  const one = d.prepare("INSERT INTO comments (set_id, post_id, msg_id, date, text, reactions, reply_to, place, sender, commenter_id, replies, context) VALUES (?, ?, ?, ?, ?, 0, NULL, ?, 'commenter', ?, 0, 0)");
  rows.forEach((p, i) => {
    const n = i % 15 === 0 ? 5 : 0;
    post.run(COMMENTS, p.id, i, n ? 'read' : 'none', n, n);
    for (let c = 1; c <= n; c++) one.run(COMMENTS, p.id, c, p.date + c, `Comment ${c}: ${'the pier is closed again and nobody says why. '.repeat(1 + ((i + c) % 5))}`, c, who[(i + c) % 300]!.id);
  });
  d.exec('COMMIT');
}

beforeAll(async () => {
  w = await combineWorldInMemory(async () => {
    const { registerQuestions } = await import('../../src/server/questions/routes.js');
    const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
    const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
    const { registerCombine } = await import('../../src/server/combined/routes.js');
    return appOf(registerQuestions(noCheck), registerQuestionForm, registerTrials, registerCombine);
  });
  const llm = await import('../../src/server/llm.js');
  const { llm: config } = (await import('../../src/server/config.js')).getConfig();
  vi.spyOn(llm, 'listModels').mockResolvedValue({
    chat: [config.readerModel || config.filterModel, config.reconcilerModel || config.writerModel].map((id) => ({ id, name: id, contextLength: 100_000, promptPrice: 0.1, completionPrice: 0.4, description: '' })),
    decisions: [],
  });
  const collection = w.collection(w.project(), { posts });
  const kept = posts.map(key);
  selections.plain = w.select(collection, 'a', { kept });
  selections.commented = w.select(collection, 'b', { kept });
  comment(selections.commented, collection);
  starts.plain = [w.select(collection, 'c', { kept })];
  starts.trial = Array.from({ length: TRIAL_TRIES }, (_, n) => w.select(collection, `d${n}`, { kept }));
  const project = w.project('Lighthouse');
  const [a, b] = ['e', 'f'].map((name) => w.select(w.collection(project, { posts }), name, { kept })) as [string, string];
  starts.combined = [(await w.combine(a, b, 'either')).id];
  // No model is asked: what the start of a run does after its answer is the job's, not the request's.
  const { setSecret } = await import('../../src/server/secrets.js');
  setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.spyOn(llm, 'chat').mockImplementation(() => new Promise(() => {}));
  vi.spyOn(llm, 'decide').mockImplementation(() => new Promise(() => {}));
}, 240_000);
afterAll(() => w.close());

const QUESTION = 'What do the fishermen say about the old harbour wall and the winter?';
const COLUMNS = [{ name: 'who', type: 'text', description: 'Who says it' }];

/** One request for a price, as the form sends it, and the longest the server was held meanwhile. */
async function price(selection: keyof typeof selections, body: object) {
  const { result, blockMs, wallMs } = await longestBlock(() =>
    w.call('POST', `/api/selections/${selections[selection]}/question-estimate`, { question: QUESTION, columns: COLUMNS, draw: 1, ...body }),
  );
  console.log(`price of ${selection}: ${Math.round(wallMs)} ms wall, longest block ${Math.round(blockMs)} ms`);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.estimate.posts).toBe(15_000);
  return blockMs;
}

const held = (blockMs: number) => expect(blockMs, `the longest block was ${Math.round(blockMs)} ms`).toBeLessThan(LIMIT_MS);

describe('the price of a question on 15,000 surviving posts', () => {
  it.each<[string, keyof typeof selections, object]>([
    ['plain', 'plain', {}],
    ['with 5,000 comments', 'commented', { comments: { set: COMMENTS } }],
  ])('holds the server for no long moment, the first and the next, %s', { timeout: 120_000 }, async (_name, selection, body) => {
    const first = await price(selection, body);
    const next = await price(selection, { ...body, question: `${QUESTION} x` });
    held(first);
    held(next);
  });
});

describe('the start of a question or a trial on 15,000 surviving posts, never priced', () => {
  it.each<[string, keyof typeof starts, string, number]>([
    ['a question', 'plain', 'analyses', LIMIT_MS],
    ['a question of a combined selection', 'combined', 'analyses', LIMIT_MS],
    ['a trial', 'trial', 'trials', TRIAL_LIMIT_MS],
  ])('holds the server for no long moment: %s', { timeout: 120_000 }, async (_name, selection, what, limit) => {
    // Only the trial has more than one selection, so only it is tried again.
    await expectShortBlock(limit, starts[selection].length, async (n) => {
      if (n > 1) await sleep(TRIAL_PAUSE_MS);
      const { result, blockMs, wallMs } = await longestBlock(() =>
        w.call('POST', `/api/selections/${starts[selection][n - 1]}/${what}`, { question: QUESTION, columns: COLUMNS, ...(what === 'trials' ? { draw: 1 } : {}) }),
      );
      console.log(`start of ${what} of ${selection}, try ${n}: ${Math.round(wallMs)} ms wall, longest block ${Math.round(blockMs)} ms`);
      expect(result.status, JSON.stringify(result.body)).toBe(202);
      return blockMs;
    });
  });
});

describe('the price of a refresh’s question on 15,000 surviving posts', () => {
  it('holds the server for no long moment until it asks', { timeout: 120_000 }, async () => {
    const collection = w.db.selectionRecord(selections.plain)!.collectionId;
    // Its own selection, so that nothing of it is loaded yet; the snapshot is made from one of a single post.
    const id = w.select(collection, 'refreshed', { kept: posts.map(key) });
    const small = w.select(collection, 'small', { kept: posts.slice(0, 1).map(key) });
    const { projectId } = w.db.selectionRecord(id)!;
    const { snapshotFor } = await import('../../src/server/questions/snapshotFor.js');
    const snapshot = snapshotFor({ question: QUESTION, columns: [] }, w.db.getProject(projectId)!, small);
    const { newStep } = await import('../../src/server/refresh/types.js');
    const { beginQuestion } = await import('../../src/server/refresh/questionAgain.js');
    const spec = { kind: 'question' as const, of: { id: 'an_earlier', name: 'Earlier', createdAt: '2026-01-01' }, oldSelectionId: 'sel_earlier', snapshot };
    // Less was shown before the start than it costs now, so it asks.
    const step = newStep('Question', spec, { most: 0.000001, expected: 0.000001 });
    const chain = { refreshId: 'ref_large', projectId, steps: [{ ...step, made: { sel_earlier: id } }, step] };

    const { result, blockMs, wallMs } = await longestBlock(() => beginQuestion(chain, step, spec));

    console.log(`a refresh’s question: ${Math.round(wallMs)} ms wall, longest block ${Math.round(blockMs)} ms`);
    expect(result).toHaveProperty('ask');
    held(blockMs);
  });
});
