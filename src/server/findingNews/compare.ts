// Two analyses of one line, compared when asked: nothing of it is stored (#164). What is said of the
// posts is taken from the comparison of the two collections (#163).

import { getDb, type Row } from '../sqlite.js';
import { compareCollections } from '../changes/compare.js';
import { loadSide } from '../changes/load.js';
import { collectionCalled } from '../combined/sides.js';
import { keyOf, sidePosts, type SidePost } from '../db/combined.js';
import { lineBefore } from '../db/refreshLine.js';
import { analysisView, findingsOf } from '../db/questions.js';
import { NAMES } from '../refresh/takeover.js';
import type { ReaderPost } from '../readers/split.js';
import { postsRead } from '../questions/origins.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { NEWS_GROUPS, type NewsAnalysis, type NewsCounts, type NewsGroup, type NewsMark, type NewsView } from '../../shared/findingNews.js';
import type { AnalysisView, FindingView } from '../../shared/questions.js';
import type { Id } from '../../shared/types.js';
import { groupFindings, placeOf, type Fate, type NewsFinding, type SideFacts } from './group.js';

/** The earlier analyses of its line that are still there and not being read right now. An answer written again stands in the line of what it was written from. */
function earlierOf(analysisId: Id): Id[] {
  const exists = getDb().prepare('SELECT made_from_id FROM analyses WHERE id = ?');
  const canBe = (b: Id) => (analysisView(b)?.status ?? 'running') !== 'running';
  for (let id: Id | null = analysisId; id; ) {
    const before = lineBefore('analysis', id).before;
    if (before) return before.filter(canBe);
    id = ((exists.get(id) as Row | undefined)?.made_from_id as Id | null) ?? null;
  }
  return [];
}

const snapshotOf = (id: Id): { snapshot: QuestionSnapshot; selectionId: Id } => {
  const row = getDb().prepare('SELECT snapshot, selection_id FROM analyses WHERE id = ?').get(id) as Row;
  return { snapshot: parseQuestionSnapshot(row.snapshot as string), selectionId: row.selection_id as Id };
};

/** What both must have asked alike; anything else that differs only means that every post was read again. */
const ASKED: [string, (s: QuestionSnapshot) => unknown][] = [
  ['the question', (s) => valueOf(s.question)?.trim()],
  ['the columns', (s) => (valueOf(s.columns) ?? []).map((c) => [c.name, c.type, c.type === 'list' ? c.values : []])],
  ['the language of the values', (s) => valueOf(s.language)],
];
/** Of what must be as it was for findings to be taken over, all that still lets the two be compared. */
const READ_WITH: [string, (s: QuestionSnapshot) => unknown][] = [
  ...NAMES.filter(([what]) => !['the question', 'the columns', 'the language'].includes(what)),
  ['the descriptions of the columns', (s) => (valueOf(s.columns) ?? []).map((c) => c.description)],
];

const differing = (of: [string, (s: QuestionSnapshot) => unknown][], a: QuestionSnapshot, b: QuestionSnapshot): string[] =>
  of.filter(([, value]) => JSON.stringify(value(a)) !== JSON.stringify(value(b))).map(([what]) => what);

/** The posts of one analysis' collection by their row, as `channel:number`. */
function keysOf(postIds: Iterable<number>): Map<number, string> {
  const rows = getDb()
    .prepare('SELECT id, channel_tg_id, msg_id FROM collection_posts WHERE id IN (SELECT value FROM json_each(?))')
    .all(JSON.stringify([...postIds])) as Row[];
  return new Map(rows.map((r) => [Number(r.id), keyOf(r.channel_tg_id as string, Number(r.msg_id))]));
}

function comments(setId: Id | undefined): Map<string, string> {
  if (!setId) return new Map();
  const rows = getDb()
    .prepare(
      `SELECT p.channel_tg_id, p.msg_id AS post, c.msg_id, c.text FROM comments c JOIN collection_posts p ON p.id = c.post_id
       WHERE c.set_id = ? AND c.context = 0`,
    )
    .all(setId) as Row[];
  return new Map(rows.map((r) => [placeOf(keyOf(r.channel_tg_id as string, Number(r.post)), Number(r.msg_id))!, r.text as string]));
}

export interface Loaded {
  view: AnalysisView;
  /** The posts that were read. */
  read: ReaderPost[];
  snapshot: QuestionSnapshot;
  selectionId: Id;
  findings: FindingView[];
  items: NewsFinding[];
}

function load(id: Id): Loaded {
  const view = analysisView(id)!;
  const { snapshot, selectionId } = snapshotOf(id);
  const findings = findingsOf(id);
  const keys = keysOf(findings.flatMap((f) => f.postId ?? []));
  const lists = view.columns.flatMap((c, i) => (c.type === 'list' ? [i] : []));
  const items = findings.map((f): NewsFinding => {
    const post = f.postId === null ? null : (keys.get(f.postId) ?? null);
    const comment = f.comment?.msgId ?? null;
    return { number: f.number, post, comment, place: placeOf(post, comment), fixed: JSON.stringify(lists.map((i) => f.values[i]?.value ?? '')), quote: f.quote, excluded: f.excluded };
  });
  return { view, read: postsRead(id, snapshot), snapshot, selectionId, findings, items };
}

/** The posts and comments of one side, and what became of each post between the two collections. */
function facts(of: Loaded, texts: Map<string, string>): SideFacts {
  const keys = keysOf(of.read.map((p) => p.postId));
  const judged = [...sidePosts(of.selectionId)];
  const being = (state: SidePost['state']) => new Set(judged.filter(([, p]) => p.state === state).map(([key]) => key));
  return { posts: texts, read: new Set(keys.values()), kept: being('kept'), unanswered: being('unanswered'), comments: comments(of.snapshot.comments?.setId) };
}

type Posts = { channel: string; msgId: number; id: number; text: string }[];
const textsOf = (posts: Posts) => new Map(posts.map((p) => [keyOf(p.channel, p.msgId), p.text]));

/** What #163 says of every post of the two collections. */
async function fatesOf(before: Id, now: Id): Promise<{ fates: Map<string, Fate>; before: Map<string, string>; now: Map<string, string> } | null> {
  if (before === now) {
    const side = await loadSide(now);
    const texts = textsOf(side!.reading.posts);
    return { fates: new Map([...texts.keys()].map((k) => [k, 'same'])), before: texts, now: texts };
  }
  const result = await compareCollections(before, now);
  if (!result.ok || result.compared.earlier.row.id !== before) return null;
  const { earlier, later, groups } = result.compared;
  const [was, is] = [earlier, later].map((s) => new Map(s.reading.posts.map((p) => [p.id, keyOf(p.channel, p.msgId)]))) as [Map<number, string>, Map<number, string>];
  const fates = new Map<string, Fate>();
  for (const id of groups.new) fates.set(is.get(id)!, 'new');
  for (const id of groups.gone) fates.set(was.get(id)!, 'gone');
  for (const [, id] of groups.edited) fates.set(is.get(id)!, 'edited');
  for (const [, id] of groups.same) fates.set(is.get(id)!, 'same');
  for (const [id, why] of groups.notComparable.earlier) fates.set(was.get(id)!, why);
  for (const [id, why] of groups.notComparable.later) fates.set(is.get(id)!, why);
  return { fates, before: textsOf(earlier.reading.posts), now: textsOf(later.reading.posts) };
}

export interface News {
  view: NewsView;
  now: Loaded;
  before: Loaded;
  /** The marks of the earlier analysis' findings by number. */
  earlierMarks: Map<number, NewsMark>;
}

export type NewsResult = { ok: true; news: News | null } | { ok: false; error: string; status: number };

/** Null where the analysis has no line, or is still being read. */
export async function newsOf(analysisId: Id, since?: Id): Promise<NewsResult> {
  const view = analysisView(analysisId);
  if (!view) return { ok: false, error: 'Analysis not found.', status: 404 };
  const ids = earlierOf(analysisId);
  if (ids.length === 0 || view.status === 'running') return { ok: true, news: null };
  const of = getDb().prepare('SELECT a.created_at, s.collection_id FROM analyses a JOIN selections s ON s.id = a.selection_id WHERE a.id = ?');
  const named = (id: Id): NewsAnalysis => {
    const row = of.get(id) as Row;
    return { id, createdAt: row.created_at as string, collection: collectionCalled(row.collection_id as Id) };
  };
  const choices = ids.map(named);
  const chosen = since === undefined ? choices[0]! : choices.find((c) => c.id === since);
  if (!chosen) return { ok: false, error: 'That analysis isn’t an earlier one of this line.', status: 404 };

  const now = load(analysisId);
  const before = load(chosen.id);
  const base = { choices, since: chosen, columns: before.view.columns, ...(before.view.origins ? { origins: before.view.origins.names } : {}), comments: Boolean(now.snapshot.comments || before.snapshot.comments) };
  const differs = differing(ASKED, before.snapshot, now.snapshot);
  const none = (more: string[]): NewsResult => ({
    ok: true,
    news: { now, before, earlierMarks: new Map(), view: { ...base, differs: more, readAgain: [], counts: [], marks: {}, only: [] } },
  });
  if (differs.length) return none(differs);

  const posts = await fatesOf(before.view.collectionId, now.view.collectionId);
  if (!posts) return none(['the collections, which aren’t of one line']);
  const marks = groupFindings(before.items, now.items, { before: facts(before, posts.before), now: facts(now, posts.now) }, posts.fates);
  const excluded = new Map(before.items.map((f) => [f.number, f.excluded]));
  // Findings of posts with comments are never taken over, so there everything was read again too.
  const readAgain = [...differing(READ_WITH, before.snapshot, now.snapshot), ...(base.comments ? ['the comments that are read with them'] : [])];

  const nowMarks: Record<number, NewsMark> = {};
  for (const f of now.items) {
    const mark: NewsMark = marks.now.get(f.number)!;
    nowMarks[f.number] = mark.same !== undefined && excluded.get(mark.same) && !f.excluded ? { ...mark, excludedBefore: true } : mark;
  }
  const paired = new Set(Object.values(nowMarks).flatMap((m) => m.same ?? []));
  const only = before.findings.flatMap((finding) => (paired.has(finding.number) ? [] : [{ finding, group: marks.before.get(finding.number)!.group }]));

  const counts = NEWS_GROUPS.map((group): NewsCounts => {
    const of = (items: NewsFinding[], side: Map<number, { group: NewsGroup }>) => items.filter((f) => side.get(f.number)!.group === group);
    const [a, b] = [of(before.items, marks.before), of(now.items, marks.now)];
    return { group, now: b.length, before: a.length, excludedNow: b.filter((f) => f.excluded).length, excludedBefore: a.filter((f) => f.excluded).length };
  }).filter((c) => c.now + c.before > 0);

  return { ok: true, news: { now, before, earlierMarks: marks.before, view: { ...base, differs: [], readAgain, counts, marks: nowMarks, only } } };
}
