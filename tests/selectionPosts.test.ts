import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mergeWorld, type MergeWorld } from './helpers/mergeWorld.js';

/** Where a selection leaves a post, for every kind of stored verdict. */

let w: MergeWorld;
beforeAll(async () => {
  w = await mergeWorld();
});
afterAll(() => w.close());

const answer = (keep: boolean, reason: string | null) => JSON.stringify({ relevance: 0.5, signal: 0.5, kind: null, keep, reason });

/** `row`: what is stored of the post, null when nothing is. */
const KINDS: { kind: string; row: [prefilter: 'keep' | 'drop', jev: string | null] | null }[] = [
  { kind: 'survived', row: ['keep', answer(true, null)] },
  { kind: 'dropped by Jev', row: ['keep', answer(false, 'jev_off_topic')] },
  { kind: 'failed', row: ['keep', answer(false, 'jev_error')] },
  { kind: 'refused', row: ['keep', answer(false, 'jev_refusal')] },
  { kind: 'passed and never asked', row: ['keep', null] },
  { kind: 'never judged', row: null },
  { kind: 'unreadable', row: ['keep', 'not json'] },
  { kind: 'dropped by the prefilter without a verdict', row: ['drop', null] },
  { kind: 'dropped by the prefilter with a failed verdict', row: ['drop', answer(false, 'jev_error')] },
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

describe('the counts of a selection', () => {
  it.each(KINDS)('are those of today for a post that $kind', async ({ row }) => {
    const { stageCounts } = await import('../src/server/db/postPages.js');
    const id = await selectionOf(row);
    const posts = w.db.listPosts(id);
    const counts = stageCounts(id);
    expect(counts.read).toBe(posts.length);
    expect(counts.read - counts.droppedByPrefilter).toBe(posts.filter((p) => p.prefilter === 'keep').length);
    expect(counts.kept).toBe(w.db.listPosts(id, { stage: 'jev' }).length);
  });
});
