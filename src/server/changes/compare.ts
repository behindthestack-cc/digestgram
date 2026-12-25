// Two collections of one line, compared when asked: nothing of it is stored (#163).

import { setImmediate } from 'node:timers/promises';
import { getDb, type Row } from '../sqlite.js';
import { lineBefore } from '../db/refreshLine.js';
import { collectionRow } from '../combine/read.js';
import { headlineOf, NOT_COMPARABLE, type Changes, type ChangesSide, type NotComparable, type SideName } from '../../shared/changes.js';
import type { Id } from '../../shared/types.js';
import { channelChanges } from './channels.js';
import { classify, type Classified } from './classify.js';
import { loadSide, type LoadedSide } from './load.js';

/** A collection and what it is the refresh of, through everything before it. */
const chainOf = (id: Id): Id[] => [id, ...(lineBefore('collection', id).before ?? [])];

export function sameLine(a: Id, b: Id): boolean {
  const chain = new Set(chainOf(a));
  return chainOf(b).some((id) => chain.has(id));
}

/** The other collections of a collection's line that can be compared with it, the oldest first. */
export function lineCollections(id: Id): Id[] {
  const rows = getDb()
    .prepare("SELECT id FROM collections WHERE project_id = (SELECT project_id FROM collections WHERE id = ?) AND status IS NOT 'being_made' ORDER BY created_at, rowid")
    .all(id) as Row[];
  return rows.map((r) => r.id as string).filter((other) => other !== id && sameLine(id, other));
}

export interface Compared {
  changes: Changes;
  groups: Classified;
  earlier: LoadedSide;
  later: LoadedSide;
}

export type CompareResult = { ok: true; compared: Compared } | { ok: false; error: string; status: number };

const olderFirst = (a: LoadedSide, b: LoadedSide): number => a.readAt.localeCompare(b.readAt) || a.row.createdAt.localeCompare(b.row.createdAt) || a.row.id.localeCompare(b.row.id);

export async function compareCollections(a: Id, b: Id): Promise<CompareResult> {
  const no = (error: string, status = 400): CompareResult => ({ ok: false, error, status });
  const rows = [collectionRow(a), collectionRow(b)];
  if (rows.some((r) => !r)) return no('Collection not found.', 404);
  if (a === b) return no('Choose two different collections.');
  if (rows.some((r) => r!.status === 'being_made')) return no('One of the two collections is still being made. Compare them when it is done.');
  if (!sameLine(a, b)) return no('These two collections aren’t of one line: neither is a refresh of the other. Combine them instead.');
  const loaded = [await loadSide(a), await loadSide(b)];
  if (loaded.some((s) => !s)) return no('Collection not found.', 404);
  const [earlier, later] = (loaded as LoadedSide[]).sort(olderFirst) as [LoadedSide, LoadedSide];
  const groups = classify(earlier.reading, later.reading);
  await setImmediate();

  const notComparable: NotComparable[] = (['earlier', 'later'] as SideName[]).flatMap((side) => {
    const reasons = [...groups.notComparable[side].values()];
    return NOT_COMPARABLE.flatMap((reason) => {
      const count = reasons.filter((r) => r === reason).length;
      return count ? [{ side, reason, count }] : [];
    });
  });
  const posts = { new: groups.new.length, edited: groups.edited.length, gone: groups.gone.length, same: groups.same.length, notComparable };
  const channels = channelChanges(earlier.channels, later.channels);
  const side = (s: LoadedSide): ChangesSide => ({ id: s.row.id, name: s.name, readAt: s.readAt, incomplete: s.row.status !== 'finished', posts: s.reading.posts.length });
  const project = getDb().prepare('SELECT name FROM projects WHERE id = ?').get(earlier.row.projectId) as Row | undefined;
  const names = (of: LoadedSide, other: LoadedSide) =>
    of.seedNames && other.seedNames ? [...of.seedNames].filter(([id]) => !other.seedNames!.has(id)).map(([, name]) => name) : [];

  return {
    ok: true,
    compared: {
      earlier,
      later,
      groups,
      changes: {
        projectId: earlier.row.projectId,
        projectName: (project?.name as string) ?? '',
        earlier: side(earlier),
        later: side(later),
        headline: headlineOf(posts, channels),
        posts,
        channels,
        seeds: { added: names(later, earlier), removed: names(earlier, later) },
      },
    },
  };
}
