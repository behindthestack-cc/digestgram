// The comments of a selection: the sets, their posts and comments, and the commenters.

import { createHmac, randomBytes } from 'node:crypto';
import type {
  CommentCandidate,
  CommentPage,
  CommentPostState,
  CommentPostView,
  CommentSettings,
  CommentSetStatus,
  CommentSetSummary,
  CommentSetView,
  CommentView,
  CommentWho,
  SetRun,
  ShownBy,
} from '../../shared/comments.js';
import { countedStance, ownTally, ownValue, reactionOf, standingOf, type CountingRules } from '../../shared/commentNumbers.js';
import { YES_FROM, type QuestionDraft } from '../../shared/commentQuestions.js';
import { languagesOfComments } from '../../shared/commentReliability.js';
import { commentsBehind, hasText, judgedComments, waitingAmong, type StoredComment } from './commentAnswers.js';
import { commentUrl } from './commentEntries.js';
import { insertQuestions, questionsOfSet, rememberQuestions } from './commentQuestions.js';
import type { Id, RunStats } from '../../shared/types.js';
import type { FetchedComment } from '../comments/port.js';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { accountsOfSet } from './commentAccounts.js';
import { close, inTransaction, mustBeBeingMade, mustStillExist } from './parts.js';
import { postUrl } from './posts.js';
import { stageOf } from './postPages.js';

/** The hash that an account is known by in this collection, with a key of its own. */
export function hashOfCollection(collectionId: Id): (kind: 'user' | 'channel', id: string) => Buffer {
  const db = getDb();
  db.prepare('INSERT OR IGNORE INTO collection_keys (collection_id, key) VALUES (?, ?)').run(collectionId, randomBytes(32));
  const { key } = db.prepare('SELECT key FROM collection_keys WHERE collection_id = ?').get(collectionId) as { key: Uint8Array };
  return (kind, id) => createHmac('sha256', key).update(`${kind}:${id}`).digest();
}

/** A post of a selection that a fetch can read, with where to find it. */
export interface PostToRead {
  postId: number;
  msgId: number;
  date: number;
  channelTgId: string;
  username: string | null;
  comments: number | 'none' | null;
  /** Whether the post was read by 0.5.0 or newer, which stored its reactions. */
  countsKnown: boolean;
}

/** The posts the selection kept. */
export function keptPosts(selectionId: Id): (PostToRead & { title: string; text: string })[] {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.msg_id, p.date, p.channel_tg_id, p.comments, p.reactions_json, c.username, c.title, substr(p.text, 1, 200) AS text,
         (SELECT cp.total FROM comment_posts cp JOIN comment_sets cs ON cs.id = cp.set_id
          WHERE p.comments IS NULL AND cp.post_id = p.id AND cp.total IS NOT NULL ORDER BY cs.created_at DESC, cs.rowid DESC LIMIT 1) AS learned
       FROM selections s
       JOIN collection_posts p ON p.collection_id = s.collection_id
       JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE s.id = ? AND ${stageOf('v')} = 'kept' ORDER BY p.date DESC, p.id`,
    )
    .all(selectionId) as Row[];
  return rows.map((r) => ({
    postId: Number(r.id),
    msgId: Number(r.msg_id),
    date: Number(r.date),
    channelTgId: r.channel_tg_id as string,
    username: (r.username as string | null) ?? null,
    title: (r.title as string | null) ?? '',
    text: r.text as string,
    // What an earlier set of this collection learned counts as known.
    comments: r.comments === 'none' ? 'none' : r.comments === null ? (r.learned === null ? null : Number(r.learned)) : Number(r.comments),
    countsKnown: r.reactions_json !== null,
  }));
}

export function candidates(selectionId: Id): CommentCandidate[] {
  return keptPosts(selectionId).map((p) => ({
    postId: p.postId,
    channelTitle: p.title,
    date: p.date,
    excerpt: p.text,
    comments: p.comments,
  }));
}

/** A post of a set as it is planned, before anything is asked. */
export interface PlannedPost {
  postId: number;
  state: 'not_reached' | 'none' | 'no_number';
  number: number | null;
}

/** The run of a new fetch and the set it fills, with the posts in the order they are served in. */
export function createCommentsRun(job: {
  selectionId: Id;
  stats: RunStats;
  settings: CommentSettings;
  posts: PlannedPost[];
  /** The user's own questions; left out, the project goes on remembering what it did. */
  questions?: QuestionDraft[];
}): { runId: Id; setId: Id } {
  const runId = newId('run');
  const setId = newId('cms');
  const ts = nowIso();
  return inTransaction(() => {
    mustStillExist('selection', job.selectionId);
    const db = getDb();
    db.prepare('INSERT INTO comment_sets (id, selection_id, status, settings, created_at) VALUES (?, ?, ?, ?, ?)').run(
      setId,
      job.selectionId,
      'being_made',
      JSON.stringify(job.settings),
      ts,
    );
    const insert = db.prepare('INSERT INTO comment_posts (set_id, post_id, position, state, number) VALUES (?, ?, ?, ?, ?)');
    job.posts.forEach((p, i) => insert.run(setId, p.postId, i, p.state, p.number));
    if (job.questions) {
      insertQuestions(setId, job.questions);
      rememberQuestions(job.selectionId, job.questions);
    }
    db.prepare(
      `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, kind, comment_set_id)
       SELECT ?, c.project_id, 'running', 'queued', ?, ?, ?, c.id, s.id, 'comments', ?
       FROM selections s JOIN collections c ON c.id = s.collection_id WHERE s.id = ?`,
    ).run(runId, JSON.stringify(job.stats), ts, ts, setId, job.selectionId);
    return { runId, setId };
  });
}

/** The number that the collection's commenter with this hash has, making one at first sight. */
function commenterOf(collectionId: Id, hash: Buffer): number {
  const db = getDb();
  const found = db.prepare('SELECT id FROM commenters WHERE collection_id = ? AND hash = ?').get(collectionId, hash) as Row | undefined;
  if (found) return Number(found.id);
  const { next_number: number } = db
    .prepare('UPDATE collection_keys SET next_number = next_number + 1 WHERE collection_id = ? RETURNING next_number - 1 AS next_number')
    .get(collectionId) as { next_number: number };
  return Number(db.prepare('INSERT INTO commenters (collection_id, hash, number) VALUES (?, ?, ?)').run(collectionId, hash, number).lastInsertRowid);
}

/** What a post has so far: the chosen comments, the ones they answer, and where the post stands. */
export interface PostRead {
  chosen: (FetchedComment & { replies: number })[];
  context: (FetchedComment & { replies: number })[];
  total: number;
  pool: number | null;
  whole: boolean;
  state: 'reading' | 'read' | 'none';
  cut: boolean;
}

/**
 * Stores what a post has so far, in one transaction, so that whatever stops the job, the set says
 * exactly what is there. Returns by how many the chosen comments grew.
 */
export function savePost(setId: Id, collectionId: Id, postId: number, post: PostRead): number {
  return inTransaction(() => {
    mustBeBeingMade('comment_set', setId);
    const insert = getDb().prepare(
      `INSERT INTO comments (set_id, post_id, msg_id, date, text, reactions, reply_to, place, sender, commenter_id, replies, context)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const seen = getDb().prepare('SELECT context FROM comments WHERE set_id = ? AND post_id = ? AND msg_id = ?');
    const update = getDb().prepare('UPDATE comments SET replies = ?, context = ? WHERE set_id = ? AND post_id = ? AND msg_id = ?');
    let added = 0;
    for (const [comments, context] of [[post.chosen, 0], [post.context, 1]] as const) {
      for (const c of comments) {
        // Asked first, so that a comment seen twice makes no commenter.
        const there = seen.get(setId, postId, c.msgId) as { context: number } | undefined;
        if (there) {
          update.run(c.replies, Math.min(there.context, context), setId, postId, c.msgId);
          if (there.context === 1 && context === 0) added++;
          continue;
        }
        const commenter = c.sender.kind === 'commenter' ? commenterOf(collectionId, c.sender.hash) : null;
        insert.run(setId, postId, c.msgId, c.date, c.text, c.reactions, c.replyTo, c.place, c.sender.kind, commenter, c.replies, context);
        if (context === 0) added++;
      }
    }
    getDb()
      .prepare('UPDATE comment_posts SET state = ?, total = ?, pool = ?, whole = ?, cut = ? WHERE set_id = ? AND post_id = ?')
      .run(post.state, post.total, post.pool, post.whole ? 1 : 0, post.cut ? 1 : 0, setId, postId);
    return added;
  });
}

/** The number of comments Telegram gave for a post that had none stored. */
export function learnNumber(setId: Id, postId: number, count: number): void {
  inTransaction(() => {
    mustBeBeingMade('comment_set', setId);
    getDb()
      .prepare('UPDATE comment_posts SET number = ?, total = ?, state = ? WHERE set_id = ? AND post_id = ?')
      .run(count, count, count === 0 ? 'none' : 'not_reached', setId, postId);
  });
}

/** Puts the posts of a set into the order they are served in, and takes out those not listed. */
export function arrangePosts(setId: Id, postIds: number[]): void {
  inTransaction(() => {
    mustBeBeingMade('comment_set', setId);
    const db = getDb();
    const keep = new Set(postIds);
    for (const { post_id } of db.prepare('SELECT post_id FROM comment_posts WHERE set_id = ?').all(setId) as { post_id: number }[]) {
      if (!keep.has(Number(post_id))) db.prepare('DELETE FROM comment_posts WHERE set_id = ? AND post_id = ?').run(setId, post_id);
    }
    const place = db.prepare('UPDATE comment_posts SET position = ? WHERE set_id = ? AND post_id = ?');
    postIds.forEach((id, i) => place.run(i, setId, id));
  });
}

export function addExtraRequests(setId: Id, requests: number): void {
  getDb().prepare('UPDATE comment_sets SET extra_requests = extra_requests + ? WHERE id = ?').run(requests, setId);
}

export function setPostState(setId: Id, postId: number, state: Exclude<CommentPostState, 'partly' | 'reading' | 'read'>): void {
  inTransaction(() => {
    mustBeBeingMade('comment_set', setId);
    getDb().prepare('UPDATE comment_posts SET state = ? WHERE set_id = ? AND post_id = ?').run(state, setId, postId);
  });
}

/** Another run of a set that is there, such as one that asks Jev about its comments. */
export function startRunOfSet(setId: Id, stats: RunStats): Id {
  const runId = newId('run');
  const ts = nowIso();
  return inTransaction(() => {
    mustStillExist('comment_set', setId);
    getDb()
      .prepare(
        `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, kind, comment_set_id)
         SELECT ?, c.project_id, 'running', 'queued', ?, ?, ?, c.id, s.id, 'comments', cs.id
         FROM comment_sets cs JOIN selections s ON s.id = cs.selection_id JOIN collections c ON c.id = s.collection_id WHERE cs.id = ?`,
      )
      .run(runId, JSON.stringify(stats), ts, ts, setId);
    return runId;
  });
}

/** What a set was fetched with; null when there is none. */
export function commentSettingsOf(setId: Id): CommentSettings | null {
  const row = getDb().prepare('SELECT settings FROM comment_sets WHERE id = ?').get(setId) as Row | undefined;
  return row ? json<CommentSettings>(row.settings, {} as CommentSettings) : null;
}

/** A set as a job or a route needs to know it; null when there is none. */
export function commentSetRecord(setId: Id): { id: Id; status: CommentSetStatus; selectionId: Id; collectionId: Id; running: boolean } | null {
  const row = getDb()
    .prepare(
      `SELECT cs.status, cs.selection_id, s.collection_id, EXISTS (SELECT 1 FROM runs r WHERE r.comment_set_id = cs.id AND r.status = 'running') AS running
       FROM comment_sets cs JOIN selections s ON s.id = cs.selection_id WHERE cs.id = ?`,
    )
    .get(setId) as Row | undefined;
  return row ? { id: setId, status: row.status as CommentSetStatus, selectionId: row.selection_id as string, collectionId: row.collection_id as string, running: Boolean(row.running) } : null;
}

export function finishCommentSet(setId: Id): void {
  close('comment_set', setId, 'finished');
}

const SUMMARY = `SELECT s.*, (SELECT r.id FROM runs r WHERE r.comment_set_id = s.id ORDER BY r.created_at, r.rowid LIMIT 1) AS run_id,
    (SELECT count(*) FROM comments c WHERE c.set_id = s.id AND c.context = 0) AS comments,
    (SELECT count(DISTINCT c.post_id) FROM comments c WHERE c.set_id = s.id AND c.context = 0) AS posts_with_comments
  FROM comment_sets s`;

const summaryOf = (r: Row): CommentSetSummary => ({
  id: r.id as string,
  runId: (r.run_id as string | null) ?? null,
  createdAt: r.created_at as string,
  status: r.status as CommentSetStatus,
  settings: json<CommentSettings>(r.settings, {} as CommentSettings),
  comments: Number(r.comments),
  postsWithComments: Number(r.posts_with_comments),
});

/** The comment sets of a selection, the newest first. */
export function commentSetsOfSelection(selectionId: Id): CommentSetSummary[] {
  const rows = getDb().prepare(`${SUMMARY} WHERE s.selection_id = ? ORDER BY s.created_at DESC, s.rowid DESC`).all(selectionId) as Row[];
  return rows.map(summaryOf);
}

function stateOf(r: Row, status: CommentSetStatus, read: number): Pick<CommentPostView, 'state' | 'why'> {
  const state = r.state as CommentPostState;
  if (state === 'read' && r.cut && r.total !== null && Number(r.total) > read) return { state: 'partly', why: 'total_limit' };
  if (state === 'reading' && status !== 'being_made') return { state: 'partly', why: 'stopped' };
  return { state, why: null };
}

const excerpt = (text: string) => (text.length > 160 ? `${text.slice(0, 159)}…` : text);

/** A set for its page. `languages`: those of the measurement (#124) that its judged comments are in. */
export function commentSetView(setId: Id): (Omit<CommentSetView, 'reliability'> & { languages: string[] }) | null {
  const db = getDb();
  const set = db.prepare(`${SUMMARY} WHERE s.id = ?`).get(setId) as Row | undefined;
  if (!set) return null;
  const summary = summaryOf(set);
  const where = db
    .prepare('SELECT c.project_id FROM selections s JOIN collections c ON c.id = s.collection_id WHERE s.id = ?')
    .get(set.selection_id as string) as Row;
  const runs = db.prepare('SELECT id, status, error, stats_json FROM runs WHERE comment_set_id = ? ORDER BY created_at, rowid').all(setId) as Row[];
  const viewOf = (r: Row | undefined): SetRun | null =>
    r ? { id: r.id as string, status: r.status as SetRun['status'], error: (r.error as string | null) ?? null } : null;
  const judged = judgedComments(setId);
  const accounts = accountsOfSet(setId);
  const questions = questionsOfSet(setId);
  const rows = db
    .prepare(
      `SELECT cp.*, p.msg_id, p.date, p.channel_tg_id, p.text, ch.username, ch.title,
         (SELECT count(*) FROM comments c WHERE c.set_id = cp.set_id AND c.post_id = cp.post_id AND c.context = 0) AS read
       FROM comment_posts cp
       JOIN collection_posts p ON p.id = cp.post_id
       LEFT JOIN collection_channels ch ON ch.collection_id = p.collection_id AND ch.tg_id = p.channel_tg_id
       WHERE cp.set_id = ? ORDER BY cp.position`,
    )
    .all(setId) as Row[];
  const posts = rows.map((r): CommentPostView => {
    const read = Number(r.read);
    const username = (r.username as string | null) ?? null;
    const chosen = judged.get(Number(r.post_id))?.chosen ?? [];
    // A post without a comment section has 0, whatever the walk stored.
    const known = r.state === 'none' ? 0 : (r.total ?? r.number);
    return {
      postId: Number(r.post_id),
      msgId: Number(r.msg_id),
      channelId: r.channel_tg_id as string,
      channelTitle: (r.title as string | null) ?? '',
      username,
      date: Number(r.date),
      excerpt: excerpt(r.text as string),
      url: postUrl(username, r.channel_tg_id as string, Number(r.msg_id)),
      ...stateOf(r, summary.status, read),
      hasText: hasText(r.text as string),
      read,
      total: known === null ? null : Number(known),
      whole: Boolean(r.whole),
      pool: r.pool === null ? null : Number(r.pool),
      reaction: reactionOf(chosen, rulesOf(summary.settings, r.text as string)),
      fewAccounts: accounts.posts.get(Number(r.post_id)) ?? null,
      own: questions.map((q) => ownTally(chosen, q.id, q.values.map((v) => v.key), summary.settings.yesFrom ?? YES_FROM)),
      waiting: waitingAmong(chosen, hasText(r.text as string), questions),
    };
  });
  const judgedTexts = [...judged.values()].flatMap((p) => p.chosen).filter((c) => c.stance || typeof c.hostile === 'number').map((c) => c.words);
  return {
    ...summary,
    selectionId: set.selection_id as string,
    projectId: where.project_id as string,
    run: viewOf(runs.find((r) => r.id === summary.runId)),
    judgedBy: viewOf(runs.filter((r) => json<Partial<RunStats>>(r.stats_json, {}).judging).at(-1)),
    posts,
    fewAccounts: accounts.set,
    questions,
    extraRequests: Number(set.extra_requests),
    exist: posts.reduce((sum, p) => sum + (p.total ?? 0), 0),
    existOpen: posts.some((p) => p.total === null),
    languages: languagesOfComments(judgedTexts),
  };
}

/** How the comments under a post are counted: by the limits its set was fetched with. */
export const rulesOf = ({ hostileFrom, sureFrom }: CommentSettings, postText: string): CountingRules => ({ postHasText: hasText(postText), hostileFrom, sureFrom });

function answersOf(
  c: StoredComment,
  rules: CountingRules,
  questions: { id: Id }[],
  yesFrom: number,
): Pick<CommentView, 'standing' | 'stance' | 'leaned' | 'hostile' | 'probabilities' | 'own'> {
  const stance = countedStance(c, rules);
  return {
    standing: standingOf(c, rules.postHasText),
    stance,
    leaned: stance === 'unsure' ? c.stance! : null,
    hostile: typeof c.hostile === 'number' ? c.hostile >= rules.hostileFrom : null,
    probabilities: c.probabilities,
    own: questions.flatMap(({ id }) => {
      const answer = c.own?.[id];
      return answer === undefined ? [] : [{ id, answer: answer === null ? null : ownValue(answer, yesFrom) }];
    }),
  };
}

export const COMMENT_PAGE = 50;

/** A page of one post's comments, newest first; null when the set doesn't have that post. */
export function commentPage(setId: Id, postId: number, before: number | null, show: ShownBy | null = null): CommentPage | null {
  const db = getDb();
  const post = db
    .prepare(
      `SELECT ch.username, p.msg_id, p.channel_tg_id, p.text, cs.settings FROM comment_posts cp
       JOIN comment_sets cs ON cs.id = cp.set_id
       JOIN collection_posts p ON p.id = cp.post_id
       LEFT JOIN collection_channels ch ON ch.collection_id = p.collection_id AND ch.tg_id = p.channel_tg_id
       WHERE cp.set_id = ? AND cp.post_id = ?`,
    )
    .get(setId, postId) as Row | undefined;
  if (!post) return null;
  const url = postUrl((post.username as string | null) ?? null, post.channel_tg_id as string, Number(post.msg_id));
  const link = (msgId: number) => commentUrl(url, msgId);
  const settings = json<CommentSettings>(post.settings, {} as CommentSettings);
  const rules = rulesOf(settings, post.text as string);
  const yesFrom = settings.yesFrom ?? YES_FROM;
  const questions = questionsOfSet(setId);
  const stored = judgedComments(setId, postId).get(postId)?.chosen ?? [];
  const storedById = new Map(stored.map((c) => [c.msgId, c]));
  // The ids behind a number go to SQLite as one value: there can be thousands.
  const behind = show ? JSON.stringify(commentsBehind(stored, show, rules, yesFrom)) : null;
  const rows = db
    .prepare(
      `SELECT c.*, m.number FROM comments c LEFT JOIN commenters m ON m.id = c.commenter_id
       WHERE c.set_id = ? AND c.post_id = ? AND c.context = 0 AND c.msg_id < ? ${behind ? 'AND c.msg_id IN (SELECT value FROM json_each(?))' : ''}
       ORDER BY c.msg_id DESC LIMIT ?`,
    )
    .all(setId, postId, before ?? Number.MAX_SAFE_INTEGER, ...(behind ? [behind] : []), COMMENT_PAGE + 1) as Row[];
  const page = rows.slice(0, COMMENT_PAGE);
  const marks = (ids: number[]) => (ids.length === 0 ? 'NULL' : ids.map(() => '?').join(', '));
  const answered = page.flatMap((r) => (r.reply_to === null ? [] : [Number(r.reply_to)]));
  const whoOf = (r: Row): CommentWho =>
    r.sender === 'commenter' ? { kind: 'commenter', number: Number(r.number) } : { kind: r.sender as 'channel' | 'admin' | 'bot' };
  const there = new Map(
    db
      .prepare(
        `SELECT c.msg_id, c.sender, c.context, c.text, m.number FROM comments c LEFT JOIN commenters m ON m.id = c.commenter_id
         WHERE c.set_id = ? AND c.post_id = ? AND c.msg_id IN (${marks(answered)})`,
      )
      .all(setId, postId, ...answered)
      .map((r) => [Number((r as Row).msg_id), r as Row]),
  );
  const answeredOf = (msgId: number): NonNullable<CommentView['replyTo']> => {
    const found = there.get(msgId);
    // One kept for context only is not in the list, so its words stand beside the answer.
    const context = Boolean(found?.context);
    return {
      msgId,
      read: found !== undefined && !context,
      who: found ? whoOf(found) : null,
      quote: context ? excerpt(found!.text as string) : null,
      url: link(msgId),
    };
  };
  const comments = page.map((r): CommentView => {
    const msgId = Number(r.msg_id);
    const replyTo = r.reply_to === null ? null : Number(r.reply_to);
    return {
      msgId,
      date: Number(r.date),
      text: r.text as string,
      reactions: Number(r.reactions),
      who: whoOf(r),
      replyTo: replyTo === null ? null : answeredOf(replyTo),
      replies: Number(r.replies),
      place: Number(r.place),
      url: link(msgId),
      ...answersOf(storedById.get(msgId)!, rules, questions, yesFrom),
    };
  });
  return { comments, next: rows.length > COMMENT_PAGE ? comments.at(-1)!.msgId : null };
}
