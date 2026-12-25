// The posts of a check found to match, which every way out works from (#149): how each was found and
// how many posts it stands for. The verdict is the second model's where it read a post, else Jev's
// (#147), and belongs in here and nowhere else.

import { checkPosts, type CheckRecord, type PostRow } from '../db/scopeChecks.js';
import { isMatch } from '../../shared/scopeCheck.js';
import { bandOf } from './secondStage.js';

export interface FoundPost {
  postId: number;
  group: 'selected' | 'left_out';
  how: 'draw' | 'search';
  /**
   * A post of the random draw stands for the posts of its group over those drawn and answered; one of
   * the search for itself. Where the second model read part of a band, those it says match stand for
   * the whole band, and the unread ones of it for none, so that nothing counts twice.
   */
  stands: number;
}

/** For each band of the sample, how many posts a post the second model read stands for, in draws. */
function perRead(drawn: PostRow[]): Map<number, number> {
  const bands = new Map<number, { answered: number; read: number }>();
  for (const row of drawn) {
    const band = bandOf(row.probability!);
    const sum = bands.get(band) ?? { answered: 0, read: 0 };
    bands.set(band, { answered: sum.answered + 1, read: sum.read + Number(row.reader !== null) });
  }
  return new Map([...bands].filter(([, b]) => b.read > 0).map(([band, b]) => [band, b.answered / b.read]));
}

export function foundPosts(check: Pick<CheckRecord, 'id' | 'groups'>): FoundPost[] {
  const answered = checkPosts(check.id).filter((r) => r.probability !== null);
  return (['selected', 'left_out'] as const).flatMap((group) => {
    const rows = answered.filter((r) => r.stratum === group);
    const drawn = rows.filter((r) => r.place !== null);
    const posts = group === 'selected' ? check.groups.selected : check.groups.leftOut;
    const each = drawn.length > 0 ? Math.max(1, posts / drawn.length) : 1;
    const factor = perRead(drawn);
    return rows
      .filter((r) => r.judged ?? r.reader ?? isMatch(r.probability!))
      .map((r): FoundPost => {
        if (r.place === null) return { postId: r.postId, group, how: 'search', stands: 1 };
        const of = factor.get(bandOf(r.probability!));
        // A post a person says matters that no model read stands for itself alone (#167).
        const own = r.reader === null && r.judged ? 1 : 0;
        return { postId: r.postId, group, how: 'draw', stands: of === undefined ? each : (r.judged ?? r.reader) ? (r.reader === null ? own : each * of) : 0 };
      });
  });
}

export const foundLeftOut = (check: Pick<CheckRecord, 'id' | 'groups'>): FoundPost[] => foundPosts(check).filter((f) => f.group === 'left_out');
