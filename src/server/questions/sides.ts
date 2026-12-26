// The side of every comment that a question reads, taken from the comment set once, when the question
// is asked (#125). The counting is the set's own (shared/commentNumbers.ts).

import { judgedComments } from '../db/commentAnswers.js';
import { rulesOf } from '../db/comments.js';
import type { SetComment } from '../readers/entries.js';
import type { ReaderPost } from '../readers/split.js';
import { countedStance, standingOf } from '../../shared/commentNumbers.js';
import { sideLetters, sidesOfLetters, type Side } from '../../shared/commentSide.js';
import type { CommentSettings } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';

/** A commenter's comment with text under a post with text, that Jev judged; everything else is not judged. */
export function sidesByPost(setId: Id, settings: CommentSettings, posts: { postId: number; text: string }[]): Record<string, string> {
  const stored = judgedComments(setId);
  return Object.fromEntries(
    posts.flatMap((post) => {
      const rules = rulesOf(settings, post.text);
      // In the order they were written, those with words: as the entries of the readers take them.
      const read = (stored.get(post.postId)?.chosen ?? []).filter((c) => c.text);
      if (read.length === 0) return [];
      const sides = read.map((c): Side => {
        const standing = standingOf(c, rules.postHasText);
        return (standing === 'judged' || standing === 'without' ? countedStance(c, rules) : null) ?? 'none';
      });
      return [[String(post.postId), sideLetters(sides)]];
    }),
  );
}

/** The entries with each comment's recorded side beside it, so that a finding of it gets it. */
export function withSides(entries: ReaderPost[], stored: ReadonlyMap<number, SetComment[]>, sides: Record<string, string>): ReaderPost[] {
  const byPost = new Map<number, Map<number, Side>>();
  const of = (postId: number): Map<number, Side> => {
    let known = byPost.get(postId);
    if (!known) {
      const letters = sidesOfLetters(sides[String(postId)] ?? '');
      const asked = (stored.get(postId) ?? []).filter((c) => !c.context && c.text.trim()).sort((a, b) => a.msgId - b.msgId);
      byPost.set(postId, (known = new Map(asked.flatMap((c, i) => (letters[i] ? [[c.msgId, letters[i]!] as const] : [])))));
    }
    return known;
  };
  return entries.map((entry) =>
    entry.comments
      ? { ...entry, comments: entry.comments.map((c) => (of(entry.postId).has(c.msgId) ? { ...c, side: of(entry.postId).get(c.msgId)! } : c)) }
      : entry,
  );
}
