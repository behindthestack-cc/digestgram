/**
 * What the measurement works from, all of it named in one file of the run folder: a copy of
 * a database at this version, the selections, the questions and the answers of an earlier first try. Database ids,
 * questions and texts stay in that folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as db from '../../src/server/db.js';
import { postsOfSelection, type GroupablePost } from '../../src/server/db/scopeChecks.js';
import { groupsOf } from '../../src/server/scopeCheck/groups.js';
import { searched } from '../../src/server/scopeCheck/search.js';
import { makePostQuestion } from '../../src/server/scopeCheck/question.js';
import { chance } from './world.js';

export interface Plan {
  /** A copy at this version, opened read-only. Its posts are those every selection is made of. */
  db: string;
  /** A selection of the collection all others are read from. */
  base: string;
  /**
   * The selections of the large collection; the first one is the one with few matching posts. `file`:
   * a selection of another copy, matched by channel and message. `random`: so many posts at random.
   */
  selections: { label: string; id?: string; file?: string; random?: number }[];
  /** The small collection of the second question. */
  small: { label: string; id: string };
  question: { question: string; seed: number };
  question2: { question: string };
  /** The folder of the first real check: answers.json, check.json and reader/reads.json. */
  first: string;
  /** The folder of the measurement of docs/research/unclear-posts.md, for the check of the criteria. */
  judged?: string;
}

export interface Selection {
  label: string;
  posts: GroupablePost[];
}

export interface Inputs {
  plan: Plan;
  collectionId: string;
  /** The posts of the collection as the base selection judged them. */
  posts: GroupablePost[];
  /** Those past the prefilter, by id. */
  past: Map<number, GroupablePost>;
  selections: Selection[];
  small: { label: string; collectionId: string; posts: GroupablePost[]; past: Map<number, GroupablePost> };
  postQuestion: string;
  postQuestion2: string;
}

/** The posts of the two groups, in the order of the collection. */
function pastPrefilter(posts: GroupablePost[]): Map<number, GroupablePost> {
  const { selected, leftOut } = groupsOf(posts);
  const inGroups = new Set([...selected, ...leftOut].map((p) => p.postId));
  return new Map(posts.filter((p) => inGroups.has(p.postId)).map((p) => [p.postId, p]));
}

const key = (p: { channelTgId: string; msgId: number }) => `${p.channelTgId}:${p.msgId}`;

function keptElsewhere(file: string, selectionId: string, byKey: Map<string, number>): Set<number> {
  const other = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = other
      .prepare(
        `SELECT p.channel_tg_id AS c, p.msg_id AS m FROM selection_posts v JOIN collection_posts p ON p.id = v.post_id
         WHERE v.selection_id = ? AND json_extract(v.jev_json, '$.keep') = 1`,
      )
      .all(selectionId) as unknown as { c: string; m: number }[];
    return new Set(
      rows.map((r) => {
        const id = byKey.get(key({ channelTgId: r.c, msgId: Number(r.m) }));
        if (id === undefined) throw new Error('A post of a selection isn’t in the collection of the base selection.');
        return id;
      }),
    );
  } finally {
    other.close();
  }
}

export const withKept = (posts: GroupablePost[], kept: Set<number>): GroupablePost[] =>
  posts.map((p) => ({ ...p, jev: { ...(p.jev ?? { relevance: 0, signal: 0, kind: 'news', reason: null }), keep: kept.has(p.postId) } }) as GroupablePost);

/** The posts of the large collection that the app's search finds, past the words too common to say anything. */
export function searchPosts(inputs: Inputs, words: string[]): number[] {
  const groups = groupsOf(inputs.posts);
  const every = { selected: [], leftOut: [...groups.selected, ...groups.leftOut], dropped: groups.dropped, notSampled: groups.notSampled };
  return [...new Set(searched(inputs.collectionId, every, words, [], []).lists.flat())];
}

/**
 * The processes of a replay open the same copies at once, and the first to open one holds it for a
 * moment: a locked copy is opened again.
 */
export function whenFree<T>(open: () => T, tries = 50): T {
  for (let i = 1; ; i++) {
    try {
      return open();
    } catch (err) {
      if (i >= tries || !/database is locked/.test((err as Error).message)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

export const openInputs = (planFile: string): Inputs => whenFree(() => open(planFile));

function open(planFile: string): Inputs {
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8')) as Plan;
  db.openDbForScript(path.resolve(plan.db));
  const posts = postsOfSelection(plan.base);
  const record = db.selectionRecord(plan.base);
  if (!record || posts.length === 0) throw new Error('The base selection isn’t in the database.');
  const past = pastPrefilter(posts);
  const byKey = new Map(posts.map((p) => [key(p), p.postId]));
  const selections = plan.selections.map((s): Selection => {
    let kept: Set<number>;
    if (s.random) {
      const ids = [...past.keys()].sort((a, b) => chance('selection', plan.question.seed, a) - chance('selection', plan.question.seed, b));
      kept = new Set(ids.slice(0, s.random));
    } else if (s.file) kept = keptElsewhere(s.file, s.id!, byKey);
    else kept = new Set(postsOfSelection(s.id!).filter((p) => p.jev?.keep === true).map((p) => p.postId));
    return { label: s.label, posts: withKept(posts, kept) };
  });
  const smallPosts = postsOfSelection(plan.small.id);
  return {
    plan,
    collectionId: record.collectionId,
    posts,
    past,
    selections,
    small: { label: plan.small.label, collectionId: db.selectionRecord(plan.small.id)!.collectionId, posts: smallPosts, past: pastPrefilter(smallPosts) },
    postQuestion: makePostQuestion(plan.question.question, []),
    postQuestion2: makePostQuestion(plan.question2.question, []),
  };
}
