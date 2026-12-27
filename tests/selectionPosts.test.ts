import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StageCounts } from '../src/shared/postPages.js';
import { mergeWorld, type MergeWorld } from './helpers/mergeWorld.js';
import { appOf } from './helpers/appOf.js';

/** Where a selection leaves a post, for every kind of stored verdict. */

let w: MergeWorld;
beforeAll(async () => {
  w = await mergeWorld(async () => appOf());
});
afterAll(() => w.close());

const answer = (keep: boolean, reason: string | null) => JSON.stringify({ relevance: 0.5, signal: 0.5, kind: null, keep, reason });

/**
 * `row`: what is stored of the post, null when nothing is. `stage`: where the counts put it. `unanswered`:
 * whether Jev was asked and gave no answer, which the message of an empty digest or question counts.
 */
const KINDS: { kind: string; row: [prefilter: 'keep' | 'drop', jev: string | null] | null; stage: keyof StageCounts; unanswered: number }[] = [
  { kind: 'survived', row: ['keep', answer(true, null)], stage: 'kept', unanswered: 0 },
  { kind: 'was dropped by Jev', row: ['keep', answer(false, 'jev_off_topic')], stage: 'droppedByJev', unanswered: 0 },
  { kind: 'failed', row: ['keep', answer(false, 'jev_error')], stage: 'withoutAnswer', unanswered: 1 },
  { kind: 'was refused', row: ['keep', answer(false, 'jev_refusal')], stage: 'withoutAnswer', unanswered: 1 },
  { kind: 'passed and was never asked', row: ['keep', null], stage: 'withoutAnswer', unanswered: 0 },
  { kind: 'was never judged', row: null, stage: 'withoutAnswer', unanswered: 0 },
  { kind: 'has an unreadable verdict', row: ['keep', 'not json'], stage: 'withoutAnswer', unanswered: 1 },
  { kind: 'was dropped by the prefilter without a verdict', row: ['drop', null], stage: 'droppedByPrefilter', unanswered: 0 },
  { kind: 'was dropped by the prefilter with a failed verdict', row: ['drop', answer(false, 'jev_error')], stage: 'droppedByPrefilter', unanswered: 1 },
];

/** A selection of one post, of which it stores `row`. */
async function selectionOf(row: (typeof KINDS)[number]['row']): Promise<string> {
  const { createSelection } = await import('../src/server/db/selections.js');
  const collectionId = w.collection(w.project(), { posts: [{ channel: '1', msgId: 1, text: 'The pier stays closed.' }] });
  const id = createSelection(collectionId);
  if (row) {
    w.db
      .getDb()
      .prepare('INSERT INTO selection_posts (selection_id, post_id, prefilter, prefilter_reason, jev_json) SELECT ?, id, ?, ?, ? FROM collection_posts WHERE collection_id = ?')
      .run(id, row[0], row[0] === 'drop' ? 'too_short' : null, row[1], collectionId);
  }
  return id;
}

describe('the survivors as a digest reads them, in slices', () => {
  it('are those of listPosts in its order, with everything stored of each', async () => {
    const { createSelection } = await import('../src/server/db/selections.js');
    const { survivorsOf } = await import('../src/server/pipeline/digest.js');
    // Several slices, seven posts to a date, and the oldest read first: every order but the right one shows.
    const posts = Array.from({ length: 1200 }, (_, i) => ({ channel: String(i % 3), msgId: i, text: `Post ${i}.`, date: 1_770_000_000 + Math.floor(i / 7) }));
    const collectionId = w.collection(w.project(), { posts });
    const id = createSelection(collectionId);
    w.db
      .getDb()
      .prepare("INSERT INTO selection_posts (selection_id, post_id, prefilter, prefilter_reason, jev_json) SELECT ?, id, 'keep', 'long_enough', ? FROM collection_posts WHERE collection_id = ?")
      .run(id, JSON.stringify({ relevance: 0.9, signal: 0.8, kind: 'news', keep: true, reason: 'on_topic' }), collectionId);

    const survivors = await survivorsOf(id);
    expect(survivors.map((p) => p.msgId)).toEqual(posts.toSorted((a, b) => b.date - a.date || a.msgId - b.msgId).map((p) => p.msgId));
    expect(survivors).toEqual(w.db.listPosts(id, { stage: 'jev' }));
  });
});

describe('the counts of a selection', () => {
  it.each(KINDS)('count a post that $kind', async ({ row, stage, unanswered }) => {
    const { jevGaveNoAnswer, stageCounts } = await import('../src/server/db/selectionPosts.js');
    const id = await selectionOf(row);
    expect(stageCounts(id)).toEqual({ read: 1, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 0, kept: 0, [stage]: 1 });
    expect(jevGaveNoAnswer(id)).toBe(unanswered);
    expect(w.db.listPosts(id, { stage: 'jev' })).toHaveLength(stage === 'kept' ? 1 : 0);
  });
});
