// Two analyses of one line, compared when asked: nothing of it is stored (#164). What is said of the
// posts is taken from the comparison of the two collections (#163).

import { getDb, type Row } from '../sqlite.js';
import { compareCollections } from '../changes/compare.js';
import { loadSide, type LoadedSide } from '../changes/load.js';
import { collectionCalled } from '../combined/sides.js';
import { collectionRow, readAtOf } from '../combine/read.js';
import { keyOf } from '../db/postKey.js';
import { stageOf } from '../db/selectionPosts.js';
import { lineBefore } from '../db/refreshLine.js';
import { analysisView, evidenceOf, findingsOf } from '../questions/view.js';
import { isAtRest } from '../db/questions.js';
import { sideNumbers } from './request.js';
import { NAMES } from '../refresh/takeover.js';
import type { ReaderPost } from '../readers/split.js';
import { postsRead } from '../questions/posts.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { NEWS_GROUPS, notAskedAlike, type NewsAnalysis, type NewsCounts, type NewsGroup, type NewsMark, type NewsView } from '../../shared/findingNews.js';
import type { AnalysisView, FindingView } from '../../shared/questions.js';
import type { Id } from '../../shared/types.js';
import { groupFindings, placeOf, type Fate, type NewsFinding, type SideFacts } from './group.js';

/** The earlier analyses of its line that are still there and not being read right now. An answer written again stands in the line of what it was written from. */
export function earlierOf(analysisId: Id): Id[] {
  const exists = getDb().prepare('SELECT made_from_id FROM analyses WHERE id = ?');
  for (let id: Id | null = analysisId; id; ) {
    const before = lineBefore('analysis', id).before;
    if (before) return before.filter(isAtRest);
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
  /** The posts that were read; empty where `unfit`. */
  read: ReaderPost[];
  /** Which posts were read isn't known, because the stored parts no longer fit them (#210). */
  unfit: boolean;
  snapshot: QuestionSnapshot;
  selectionId: Id;
  findings: FindingView[];
}

function load(id: Id, view = analysisView(id)!): Loaded {
  const { snapshot, selectionId } = snapshotOf(id);
  const read = postsRead(id, snapshot);
  return { view, read: read ?? [], unfit: !read, snapshot, selectionId, findings: findingsOf(id) };
}

/** How many posts and channels of a side were read, for the request and for the page. */
export const amountsOf = ({ view, read }: Loaded): { postsRead: number; channels: number } => ({ postsRead: view.postsRead, channels: new Set(read.map((p) => p.channelTgId)).size });

/** The findings of one side, each at its post or comment. */
function itemsOf({ view, findings }: Loaded, { keys }: Posts): NewsFinding[] {
  const lists = view.columns.flatMap((c, i) => (c.type === 'list' ? [i] : []));
  return findings.map((f) => {
    const post = f.postId === null ? null : (keys.get(f.postId) ?? null);
    const comment = f.comment?.msgId ?? null;
    return { number: f.number, post, comment, place: placeOf(post, comment), fixed: JSON.stringify(lists.map((i) => f.values[i]?.value ?? '')), quote: f.quote, excluded: f.excluded };
  });
}

/** What one side had of the posts and comments. */
function facts(of: Loaded, { keys, texts }: Posts): SideFacts {
  const judged = getDb()
    .prepare(
      `SELECT p.id, ${stageOf('v')} AS stage FROM selections s JOIN collection_posts p ON p.collection_id = s.collection_id
       LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id WHERE s.id = ?`,
    )
    .all(of.selectionId) as Row[];
  const being = (stage: string) => new Set(judged.flatMap((r) => (r.stage === stage ? [keys.get(Number(r.id))!] : [])));
  return { posts: texts, read: new Set(of.read.flatMap((p) => keys.get(p.postId) ?? [])), kept: being('kept'), unanswered: being('no_answer'), comments: comments(of.snapshot.comments?.setId) };
}

/** The posts of one of the two collections as `channel:number`: by their row, and with their texts. */
interface Posts {
  keys: Map<number, string>;
  texts: Map<string, string>;
}
function postsOf({ reading }: LoadedSide): Posts {
  const keys = new Map(reading.posts.map((p) => [p.id, keyOf(p.channel, p.msgId)]));
  return { keys, texts: new Map(reading.posts.map((p) => [keys.get(p.id)!, p.text])) };
}

type Fates = { fates: Map<string, Fate>; before: Posts; now: Posts };

/** What #163 says of every post of the two collections, or why it says nothing. */
async function fatesOf(before: Id, now: Id): Promise<Fates | string> {
  if (before === now) {
    const posts = postsOf((await loadSide(now))!);
    return { fates: new Map([...posts.texts.keys()].map((k) => [k, 'same'])), before: posts, now: posts };
  }
  const result = await compareCollections(before, now);
  if (!result.ok) return result.error;
  const { earlier, later, groups } = result.compared;
  if (earlier.row.id !== before) return 'The posts of the earlier analysis were read after those of this one.';
  const [was, is] = [postsOf(earlier), postsOf(later)];
  const fates = new Map<string, Fate>();
  for (const id of groups.new) fates.set(is.keys.get(id)!, 'new');
  for (const id of groups.gone) fates.set(was.keys.get(id)!, 'gone');
  for (const [, id] of groups.edited) fates.set(is.keys.get(id)!, 'edited');
  for (const [, id] of groups.same) fates.set(is.keys.get(id)!, 'same');
  for (const [id, why] of groups.notComparable.earlier) fates.set(was.keys.get(id)!, why);
  for (const [id, why] of groups.notComparable.later) fates.set(is.keys.get(id)!, why);
  return { fates, before: was, now: is };
}

export interface News {
  view: NewsView;
  now: Loaded;
  before: Loaded;
  /** The marks of the earlier analysis' findings by number. */
  earlierMarks: Map<number, NewsMark>;
}

export type NewsResult = { ok: true; news: News | null } | { ok: false; error: string; status: number };

/** The day on which reading its posts from Telegram ended, of a merged one the last of its parts: as what changed in the posts shows it. */
export const readOn = (collectionId: Id): string => readAtOf(collectionRow(collectionId)!).slice(0, 10);

/** Null where the analysis has no line, or is still being read. */
export async function newsOf(analysisId: Id, since?: Id): Promise<NewsResult> {
  const view = analysisView(analysisId);
  if (!view) return { ok: false, error: 'Analysis not found.', status: 404 };
  const ids = earlierOf(analysisId);
  if (ids.length === 0 || view.status === 'running') return { ok: true, news: null };
  const of = getDb().prepare('SELECT a.created_at, s.collection_id FROM analyses a JOIN selections s ON s.id = a.selection_id WHERE a.id = ?');
  const named = (id: Id): NewsAnalysis => {
    const row = of.get(id) as Row;
    return { id, createdAt: row.created_at as string, collection: collectionCalled(row.collection_id as Id), readOn: readOn(row.collection_id as Id) };
  };
  const choices = ids.map(named);
  const chosen = since === undefined ? choices[0]! : choices.find((c) => c.id === since);
  if (!chosen) return { ok: false, error: 'That analysis isn’t an earlier one of this line.', status: 404 };

  const now = load(analysisId, view);
  const before = load(chosen.id);
  const base = { choices, since: chosen, columns: before.view.columns, ...(before.view.origins ? { origins: before.view.origins.names } : {}), comments: Boolean(now.snapshot.comments || before.snapshot.comments), ...(before.view.collectionId === now.view.collectionId ? { oneReading: true as const } : {}) };
  const differs = differing(ASKED, before.snapshot, now.snapshot);
  const none = (why: string): NewsResult => ({
    ok: true,
    news: { now, before, earlierMarks: new Map(), view: { ...base, notCompared: why, readAgain: [], counts: [], marks: {}, only: [] } },
  });
  if (differs.length) return none(notAskedAlike(differs));
  if (before.unfit || now.unfit) return none('Nothing is compared. The posts of one of the two no longer split into the parts that were stored for it.');

  const posts = await fatesOf(before.view.collectionId, now.view.collectionId);
  if (typeof posts === 'string') return none(`Nothing is compared. ${posts}`);
  const items = { before: itemsOf(before, posts.before), now: itemsOf(now, posts.now) };
  const marks = groupFindings(items.before, items.now, { before: facts(before, posts.before), now: facts(now, posts.now) }, posts.fates);
  const excluded = new Map(items.before.map((f) => [f.number, f.excluded]));
  // Findings of posts with comments are never taken over, so there everything was read again too.
  const readAgain = [...differing(READ_WITH, before.snapshot, now.snapshot), ...(base.comments ? ['the comments that are read with them'] : [])];

  const nowMarks: Record<number, NewsMark> = {};
  for (const f of items.now) {
    const mark: NewsMark = { ...marks.now.get(f.number)!, ...(f.comment === null ? {} : { comment: true as const }) };
    nowMarks[f.number] = mark.same !== undefined && excluded.get(mark.same) && !f.excluded ? { ...mark, excludedBefore: true } : mark;
  }
  const paired = new Set(Object.values(nowMarks).flatMap((m) => m.same ?? []));
  const only = before.findings.flatMap((finding) => (paired.has(finding.number) ? [] : [{ finding, group: marks.before.get(finding.number)!.group }]));

  // Of the findings that the written answer is made of: the verified ones that aren't excluded.
  const numbers = (['before', 'now'] as const).map((when) => {
    const of = when === 'now' ? now : before;
    return sideNumbers(when, amountsOf(of), evidenceOf(of.view.id));
  });
  const counts = NEWS_GROUPS.map((group): NewsCounts => {
    const of = (items: NewsFinding[], side: Map<number, { group: NewsGroup }>) => items.filter((f) => side.get(f.number)!.group === group);
    const [a, b] = [of(items.before, marks.before), of(items.now, marks.now)];
    return { group, now: b.length, before: a.length, excludedNow: b.filter((f) => f.excluded).length, excludedBefore: a.filter((f) => f.excluded).length };
  }).filter((c) => c.now + c.before > 0);

  return { ok: true, news: { now, before, earlierMarks: marks.before, view: { ...base, notCompared: null, numbers, readAgain, counts, marks: nowMarks, only } } };
}
