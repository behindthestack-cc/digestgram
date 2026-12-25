/**
 * The check of a selection's own criteria, as #148 makes it: Jev answered them for every post when
 * the selection was made, so both groups are whole, and the second model reads within the check's
 * limit, in the app's order. There is no full knowledge here.
 */
import fs from 'node:fs';
import * as db from '../../src/server/db.js';
import type { GroupablePost, PostRow } from '../../src/server/db/scopeChecks.js';
import { REFUSED } from '../../src/server/db/scopeChecks.js';
import { questionFromBrief } from '../../src/server/pipeline/secondReader.js';
import { drawOrder } from '../../src/server/scopeCheck/draw.js';
import { groupsOf } from '../../src/server/scopeCheck/groups.js';
import { choosePosts, readerSettings, readingBudget } from '../../src/server/scopeCheck/reading.js';
import { valueOf } from '../../src/shared/snapshotValue.js';
import type { Price } from '../../src/server/selections/estimate.js';
import { DEFAULT_LIMITS } from '../../src/shared/scopeCheck.js';
import { measured } from './replay.js';

export function criteriaCheck(baseSelection: string, posts: GroupablePost[], seed: number) {
  const snapshot = db.selectionSnapshot(baseSelection)!;
  const recorded = <T>(v: Parameters<typeof valueOf<T>>[0]): T => {
    if (v?.origin !== 'recorded') throw new Error('The selection doesn’t say its criteria.');
    return v.recorded as T;
  };
  const brief = {
    topicStatement: recorded<string>(snapshot.criteria.topicStatement),
    coverage: recorded<string[]>(snapshot.criteria.coverage),
    filterRules: recorded<string[]>(snapshot.criteria.filterRules),
  };
  const words = [brief.topicStatement, brief.coverage.length ? `Covered: ${brief.coverage.join('; ')}.` : '', brief.filterRules.length ? `Rules: ${brief.filterRules.join('; ')}.` : ''].filter(Boolean).join(' ');
  const groups = groupsOf(posts);
  const rows: PostRow[] = (
    [
      ['selected', groups.selected],
      ['left_out', groups.leftOut],
    ] as const
  ).flatMap(([stratum, list]) =>
    drawOrder(list, seed, stratum).map((p, place) => ({ postId: p.postId, stratum, place, probability: p.jev?.relevance ?? null, failure: p.jev ? null : REFUSED, reader: null })),
  );
  const byId = new Map([...groups.selected, ...groups.leftOut].map((p) => [p.postId, p]));
  const sizes = { selectedSize: groups.selected.length, leftOutSize: groups.leftOut.length };
  const counts = { selected: groups.selected.length, leftOut: groups.leftOut.length };
  return {
    rows,
    byId,
    words,
    question: questionFromBrief(brief),
    /** The posts the check would read with this much left, in its order. */
    choose(maxUsd: number, price: Price): number[] {
      const settings = readerSettings()!;
      const budgetUsd = Math.min(maxUsd, readingBudget(0, true));
      return choosePosts({ seed, postQuestion: words, groups: counts, ...sizes }, rows, byId, { budgetUsd, price, perRequest: settings.postsPerRequest, effort: settings.effort }).rows.map((r) => r.postId);
    },
    result(verdicts: Map<number, boolean>) {
      const read = rows.map((r) => ({ ...r, reader: verdicts.get(r.postId) ?? null }));
      return measured(DEFAULT_LIMITS, counts, sizes, read, [], false).measurement;
    },
  };
}

const STRONG = 'google/gemini-3.8-flash (effort low)';

/** What the strong model of the earlier measurement said of posts of this project, by channel and message. */
export function judgedVerdicts(folder: string, projectId: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const language of ['fa', 'ru']) {
    const file = `${folder}/${language}-answers.json`;
    if (!fs.existsSync(file)) continue;
    const answers = JSON.parse(fs.readFileSync(file, 'utf8')) as { judge: Record<string, Record<string, { relevant: boolean; excluded: boolean }>> };
    for (const [id, v] of Object.entries(answers.judge[STRONG] ?? {})) {
      const [project, post] = id.split('|');
      if (project === projectId) out.set(post!, v.relevant && !v.excluded);
    }
  }
  return out;
}

export interface Compared {
  posts: number;
  strongYes: number;
  readerJudged: number;
  readerAgrees: number;
  jevAgrees: number;
}

export function compare(strong: Map<string, boolean>, rows: PostRow[], byId: Map<number, GroupablePost>, verdicts: Map<number, boolean>): Compared {
  const out = { posts: 0, strongYes: 0, readerJudged: 0, readerAgrees: 0, jevAgrees: 0 };
  for (const r of rows) {
    const post = byId.get(r.postId)!;
    const said = strong.get(`${post.channelTgId}:${post.msgId}`);
    if (said === undefined || r.probability === null) continue;
    out.posts++;
    out.strongYes += Number(said);
    out.jevAgrees += Number((r.probability >= 0.5) === said);
    const reader = verdicts.get(r.postId);
    if (reader !== undefined) {
      out.readerJudged++;
      out.readerAgrees += Number(reader === said);
    }
  }
  return out;
}
