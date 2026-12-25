// A selection made of a group of two collections compared (#163): no criteria, no model, no cost. It
// lives in the collection that holds its posts.

import { inTransaction, close, mustStillExist } from '../db/parts.js';
import { createSelection, insertSelectionPosts } from '../db/selections.js';
import { getDb, type Row } from '../sqlite.js';
import { unknown, recorded, type SelectionSnapshot } from '../snapshot.js';
import { groupTitle, type FromChanges } from '../../shared/changes.js';
import type { Id } from '../../shared/types.js';
import type { Compared } from './compare.js';
import { groupOf } from './groups.js';

export type ChooseResult = { ok: true; selectionId: Id; posts: number } | { ok: false; error: string };

export function chooseGroup(compared: Compared, key: string, name: string | undefined, pair?: [Id, Id]): ChooseResult {
  const found = groupOf(compared, key, pair);
  if (!found.ok) return found;
  const { group } = found;
  if (group.ids.length === 0) return { ok: false, error: 'This group holds no post, so there is nothing to make.' };
  const side = (s: Compared['earlier']) => ({ id: s.row.id, name: s.name, readAt: s.readAt });
  const from: FromChanges = { kind: 'changes', earlier: side(compared.earlier), later: side(compared.later), group: key, posts: group.ids.length };
  const made = name?.trim() || `${groupTitle(key)} since ${compared.earlier.readAt.slice(0, 10)}`;
  const chosen = new Set(group.ids);
  const selectionId = inTransaction(() => {
    mustStillExist('collection', group.collectionId);
    const id = createSelection(group.collectionId, snapshotOf(from), made, made);
    const rows = getDb().prepare('SELECT id, channel_tg_id FROM collection_posts WHERE collection_id = ? ORDER BY id').all(group.collectionId) as Row[];
    insertSelectionPosts(
      id,
      rows.map((r) => {
        const kept = chosen.has(Number(r.id));
        // As where Jev is off, a kept post has no score of its own: the reason says why it is there.
        return {
          postId: Number(r.id),
          channelTgId: r.channel_tg_id as string,
          prefilter: 'keep' as const,
          prefilterReason: null,
          jev: null,
          verdict: { relevance: kept ? 1 : 0, signal: kept ? 1 : 0, kind: null, keep: kept, reason: kept ? 'from_changes' : 'not_in_changes' },
        };
      }),
    );
    close('selection', id, 'finished');
    return id;
  });
  return { ok: true, selectionId, posts: group.ids.length };
}

/** Nothing was asked of these posts, so criteria, thresholds and filter settings are unknown. */
function snapshotOf(from: FromChanges): SelectionSnapshot {
  const nothing = <K extends object>(keys: (keyof K)[]) => Object.fromEntries(keys.map((k) => [k, unknown])) as unknown as K;
  return {
    version: 4,
    criteria: { topicStatement: unknown, coverage: unknown, filterRules: unknown },
    thresholds: { relevanceThreshold: unknown, minSignal: unknown },
    dropKinds: unknown,
    wording: unknown,
    startedFrom: recorded(from),
    prefilter: nothing<SelectionSnapshot['prefilter']>([
      'minTextLength', 'minViews', 'dropForwards', 'dropLinkOnly', 'dropAdPatterns', 'adPatterns', 'nearDuplicateThreshold',
      'languages', 'linkOnlyMinLetters', 'scriptMinLetters', 'scriptMinShare', 'simhashBits', 'shingles', 'languageScripts',
    ]),
    jev: nothing<SelectionSnapshot['jev']>(['enabled', 'model', 'maxCharsPerPost', 'maxPostsPerRequest', 'maxCharsPerRequest', 'askKind']),
  };
}
