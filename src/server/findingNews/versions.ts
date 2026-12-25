// The text a finding is from, in the collections of both analyses (#164): of its post, or of its comment.

import { getDb, type Row } from '../sqlite.js';
import type { TextVersions } from '../../shared/findingNews.js';
import type { Id } from '../../shared/types.js';
import { earlierOf } from './compare.js';

/** Null where one of the two doesn't have it, or `since` isn't an earlier analysis of the line. */
export function versionsOf(analysisId: Id, since: Id, of: 'now' | 'before', number: number): TextVersions | null {
  if (!Number.isInteger(number) || !earlierOf(analysisId).includes(since)) return null;
  const place = getDb()
    .prepare('SELECT p.channel_tg_id, p.msg_id, f.comment_msg_id FROM findings f JOIN collection_posts p ON p.id = f.post_id WHERE f.analysis_id = ? AND f.number = ?')
    .get(of === 'now' ? analysisId : since, number) as Row | undefined;
  if (!place) return null;
  const text = getDb().prepare(
    `SELECT CASE WHEN ?4 IS NULL THEN p.text ELSE (
        SELECT c.text FROM comments c WHERE c.set_id = json_extract(a.snapshot, '$.comments.setId') AND c.post_id = p.id AND c.msg_id = ?4 AND c.context = 0
      ) END AS text
     FROM analyses a JOIN selections s ON s.id = a.selection_id
     JOIN collection_posts p ON p.collection_id = s.collection_id AND p.channel_tg_id = ?2 AND p.msg_id = ?3
     WHERE a.id = ?1`,
  );
  const [before, now] = [since, analysisId].map((id) => (text.get(id, place.channel_tg_id as string, Number(place.msg_id), place.comment_msg_id as number | null) as Row | undefined)?.text);
  return typeof before === 'string' && typeof now === 'string' ? { before, now } : null;
}
