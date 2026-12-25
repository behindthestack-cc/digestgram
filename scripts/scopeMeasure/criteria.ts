/**
 * The check of a selection's own criteria (#148), made once by the app's own code: what a digest of the
 * selection starts, with its groups, its choice of posts, its limit of the cost, its result and its
 * words. The database is the app's, named by CONFIG_PATH, and is written to: a copy of its own.
 */
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import * as db from '../../src/server/db.js';
import { checkPosts, checkRecord, checksOf, postsOfSelection, type GroupablePost, type PostRow } from '../../src/server/db/scopeChecks.js';
import { runCheckOfDigest, setRunCheck } from '../../src/server/db/runChecks.js';
import { groupsOf } from '../../src/server/scopeCheck/groups.js';
import { noteOf } from '../../src/server/scopeCheck/linked.js';
import { checkForDigest } from '../../src/server/scopeCheck/ofCriteria.js';
import { scopeValues } from '../../src/server/scopeCheck/values.js';
import { scopeView } from '../../src/server/scopeCheck/view.js';
import { foundSentences } from '../../src/shared/checkWords.js';
import { readingSentence } from '../../src/shared/scopeCheckWords.js';
import type { Store } from './store.js';

/** What is stored of the check, and the report says. No text of a post and no criteria. */
export interface CriteriaResult {
  results: string[];
  share: { low: number; high: number } | null;
  selected: { posts: number; low: number; high: number };
  leftOut: { posts: number; low: number; high: number };
  planned: number;
  read: number;
  /** The reading stopped before the limit of the cost. */
  limited: boolean;
  /** The app's sentences on it. */
  sentences: string[];
  compared: Compared | null;
}

export const storedCriteria = (store: Store): CriteriaResult | null => (store.lines().findLast((l) => l.t === 'done' && l.q === 'criteria' && l.criteria)?.criteria as CriteriaResult | undefined) ?? null;

export interface CriteriaStep {
  store: Store;
  /** The selection, and how many of its posts past the prefilter it keeps: the copy must be the one meant. */
  selectionId: string;
  kept: number;
  maxUsd: number;
  estimate: boolean;
  /** The folder of the measurement of docs/research/unclear-posts.md. */
  judged?: string;
  log: (text: string) => void;
}

const say = (log: CriteriaStep['log'], c: CriteriaResult) => {
  log(`Read ${c.read} of ${c.planned} planned posts${c.limited ? ' (fewer than it would have, because of the cost)' : ''}; selected ${c.selected.posts} posts, ${c.selected.low} to ${c.selected.high} match; left out ${c.leftOut.posts}, ${c.leftOut.low} to ${c.leftOut.high} match.`);
  c.sentences.forEach(log);
};

/** One check, ever: a stored one is shown again. False when the app made none or it ended without a reading. */
export async function criteriaStep({ store, selectionId, kept, maxUsd, estimate, judged, log }: CriteriaStep): Promise<boolean> {
  const had = storedCriteria(store);
  if (had) return say(log, had), true;
  const selection = db.selectionRecord(selectionId);
  if (!selection) throw new Error('The selection isn’t in this database.');
  const groups = groupsOf(postsOfSelection(selectionId));
  if (groups.selected.length !== kept) throw new Error(`This selection keeps ${groups.selected.length} posts, not ${kept}: it isn’t the one meant.`);
  const { limitUsd, reader } = scopeValues(selection.projectId);
  if (!reader) throw new Error('No second model is set.');
  log(`The check of the criteria: ${groups.selected.length} selected and ${groups.leftOut.length} left-out posts, at most $${limitUsd}; paid so far $${store.spent().toFixed(4)} of $${maxUsd}.`);
  if (estimate) return true;
  if (store.spent() + limitUsd > maxUsd) throw new Error('What the check may cost would go over the limit.');
  const run = db.listRuns(selection.projectId).find((r) => r.selectionId === selectionId && r.digestId);
  if (!run) throw new Error('No digest was made of this selection here.');

  const id = `read-criteria-${store.lines().length}`;
  store.add({ t: 'reserve', id, step: 'read', q: 'criteria', usd: limitUsd });
  // Nothing of an earlier digest of it must stand in the run's link.
  setRunCheck(run.id, {});
  checkForDigest(run.id, selectionId);
  // Nothing hands back the end of it: the run's link says which check it is, or why there is none.
  const linked = () => runCheckOfDigest(run.digestId!);
  const running = () => {
    const of = linked();
    if (of?.why) return false;
    const check = of?.checkId ? checkRecord(of.checkId) : null;
    if (check) return check.status === 'running';
    return !checksOf(selectionId).some((c) => c.about === 'criteria' && c.status !== 'running');
  };
  for (let i = 0; running(); i++) {
    if (i > 900) throw new Error('The check hasn’t ended after 15 minutes.');
    await wait(1000);
  }
  const checkId = linked()?.checkId;
  if (!checkId) {
    store.add({ t: 'done', id, step: 'read', q: 'criteria', usd: 0 });
    throw new Error(`The app made no check: ${linked()?.why ?? 'it gave no reason'}`);
  }
  const view = scopeView(checkId)!;
  const rows = checkPosts(checkId);
  const answers = rows.flatMap((r) => (r.reader === null ? [] : [{ id: r.postId, value: r.reader }]));
  const done = { t: 'done' as const, id, step: 'read' as const, q: 'criteria', usd: view.costUsd, answers };
  if (view.status !== 'done' || !view.reading || view.reading.note !== null) {
    store.add(done);
    log(`The check ended without a reading: ${view.error ?? view.reading?.why ?? view.status}.`);
    return false;
  }
  const m = view.measurement;
  const strong = judged ? judgedVerdicts(judged, selection.projectId) : null;
  const byId = new Map([...groups.selected, ...groups.leftOut].map((p) => [p.postId, p]));
  const criteria: CriteriaResult = {
    results: m.results,
    share: m.share && { low: m.share.low, high: m.share.high },
    selected: { posts: m.selected.posts, low: m.selected.low, high: m.selected.high },
    leftOut: { posts: m.leftOut.posts, low: m.leftOut.low, high: m.leftOut.high },
    planned: view.reading.planned,
    read: view.reading.read,
    limited: view.reading.limited,
    sentences: [...foundSentences(noteOf(checkId)!), readingSentence(view.reading)].filter((s): s is string => Boolean(s)),
    compared: strong && compare(strong, rows, byId, new Map(answers.map((a) => [a.id, a.value]))),
  };
  store.add({ ...done, criteria });
  say(log, criteria);
  return true;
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
