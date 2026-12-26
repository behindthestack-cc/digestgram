// The posts a result cites (#113), read from how it is stored.
//
// A digest cites the posts its document quotes or lists as worth opening (by their key) and those it
// links to. A question's analysis cites the posts of its verified findings that aren't excluded and
// that the answer names; without an answer, of all of them.

import { getDb, json, type Row } from '../sqlite.js';
import { keyOf } from './postKey.js';
import { listPosts } from './selectionPosts.js';
import type { WrittenAnswer } from '../../shared/answers.js';
import type { ResultKind } from '../../shared/madeFrom.js';
import type { DigestDoc, Id } from '../../shared/types.js';

export interface Cited {
  /** The question, or the digest's title. */
  name: string;
  /** Row ids, among the posts the selection kept. */
  posts: number[];
}

/** Null when there is no such result of this selection. */
export function citedBy(kind: ResultKind, id: Id, selectionId: Id): Cited | null {
  return kind === 'analysis' ? citedByAnalysis(id, selectionId) : citedByDigest(id, selectionId);
}

function citedByAnalysis(id: Id, selectionId: Id): Cited | null {
  const own = getDb()
    .prepare(
      `SELECT answer, COALESCE(json_extract(snapshot, '$.question.recorded'), '') AS question
       FROM analyses WHERE id = ? AND selection_id = ? AND kind = 'question'`,
    )
    .get(id, selectionId) as Row | undefined;
  if (!own) return null;
  const answer = json<WrittenAnswer | null>(own.answer, null);
  const named = answer && new Set(answer.sections.flatMap((s) => s.statements.flatMap((t) => t.findings)));
  const rows = getDb()
    .prepare('SELECT number, post_id FROM findings WHERE analysis_id = ? AND verified = 1 AND excluded = 0 AND post_id IS NOT NULL ORDER BY number')
    .all(id) as Row[];
  const posts = rows.filter((r) => !named || named.has(Number(r.number))).map((r) => Number(r.post_id));
  return { name: own.question as string, posts: kept(selectionId, new Set(posts)) };
}

/** The keys and links of the posts that a digest's document quotes, lists or links to. */
export function citedKeys(doc: DigestDoc | null): { keys: Set<string>; links: Set<string> } {
  const keys = new Set<string>();
  const links = new Set<string>();
  const walk = (node: unknown, name?: string): void => {
    if (typeof node === 'string') {
      if (name === 'postId') keys.add(node);
      for (const url of node.match(/https?:\/\/[^\s)\]<>"'«»]+/g) ?? []) links.add(url.replace(/[.,;:!?…]+$/, ''));
    } else if (Array.isArray(node)) node.forEach((n) => walk(n));
    else if (node && typeof node === 'object') for (const [key, child] of Object.entries(node)) walk(child, key);
  };
  walk(doc);
  return { keys, links };
}

function citedByDigest(id: Id, selectionId: Id): Cited | null {
  const own = getDb()
    .prepare('SELECT d.title, d.doc_json FROM digests d JOIN analyses a ON a.id = d.analysis_id WHERE d.id = ? AND a.selection_id = ?')
    .get(id, selectionId) as Row | undefined;
  if (!own) return null;
  const { keys, links } = citedKeys(json<DigestDoc | null>(own.doc_json, null));
  const posts = listPosts(selectionId, { stage: 'jev' }).filter((p) => keys.has(keyOf(p.channelTgId, p.msgId)) || links.has(p.url));
  return { name: own.title as string, posts: posts.map((p) => p.id!) };
}

/** Those of the posts that the selection kept, in the order of the collection. */
function kept(selectionId: Id, posts: Set<number>): number[] {
  return listPosts(selectionId, { stage: 'jev' })
    .map((p) => p.id!)
    .filter((id) => posts.has(id))
    .sort((a, b) => a - b);
}
