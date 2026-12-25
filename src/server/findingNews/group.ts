// Every finding of two analyses into exactly one group (#164), by code, from what is known of its
// post on both sides. Nothing is new or gone that a limit, another walk, a post that wasn't read or
// a model's other reading could explain.

import { matchFindings, SHARED_WORDS, wordsOf, type Matchable, type NewsGroup } from '../../shared/findingNews.js';
import { normalise } from '../../shared/normalise.js';
import type { Reason } from '../../shared/changes.js';

/** What the comparison of the two collections says of a post (#163). */
export type Fate = 'new' | 'edited' | 'same' | 'gone' | Reason;

export interface NewsFinding extends Matchable {
  /** `channel:number` of its post; null where it names none. */
  post: string | null;
  /** The number of its comment under the post. */
  comment: number | null;
}

/** What one analysis had of the posts, by `channel:number`, and of comments by `channel:number#comment`. */
export interface SideFacts {
  read: Set<string>;
  kept: Set<string>;
  /** Posts the filter got no answer about: nobody knows whether they would be kept. */
  unanswered: Set<string>;
  posts: Map<string, string>;
  comments: Map<string, string>;
}

export interface Mark {
  group: NewsGroup;
  /** The number of the same finding in the other analysis. */
  same?: number;
}

export const placeOf = (post: string | null, comment: number | null): string | null => (post === null || comment === null ? post : `${post}#${comment}`);

/** Where a reader's quote may reach over from one sentence into the next. */
const SENTENCE_END = /(?<=[.!?…؟۔])\s+|\n+/u;

/**
 * Whether a quote stands in a text. One that reaches from a sentence that stands there into one that
 * doesn't is judged by the larger part: where a reader cut its quote says nothing about an edit.
 * A post's text is read once, however many findings it has.
 */
function standing() {
  const read = new Map<string, string>();
  return (quote: string, text: string | undefined): boolean => {
    if (text === undefined) return false;
    if (text.includes(quote)) return true;
    let as = read.get(text);
    if (as === undefined) read.set(text, (as = normalise(text)));
    const holds = (part: string) => as.includes(normalise(part).trim());
    if (holds(quote)) return true;
    const words = (parts: string[]) => parts.reduce((n, part) => n + wordsOf(part).length, 0);
    const sentences = quote.split(SENTENCE_END);
    return sentences.length > 1 && words(sentences.filter(holds)) >= SHARED_WORDS * words(sentences);
  };
}

export function groupFindings(
  before: NewsFinding[],
  now: NewsFinding[],
  sides: { before: SideFacts; now: SideFacts },
  fates: ReadonlyMap<string, Fate>,
): { before: Map<number, Mark>; now: Map<number, Mark> } {
  const marks = { before: new Map<number, Mark>(), now: new Map<number, Mark>() };
  const stands = standing();
  for (const [a, b] of matchFindings(before, now)) {
    marks.before.set(a.number, { group: 'known', same: b.number });
    marks.now.set(b.number, { group: 'known', same: a.number });
  }
  for (const f of before) if (!marks.before.has(f.number)) marks.before.set(f.number, { group: alone(f, 'before') });
  for (const f of now) if (!marks.now.has(f.number)) marks.now.set(f.number, { group: alone(f, 'now') });
  return marks;

  /** The group of a finding that the other analysis has no counterpart of. */
  function alone(f: NewsFinding, side: 'before' | 'now'): NewsGroup {
    const other = sides[side === 'now' ? 'before' : 'now'];
    if (f.post === null) return 'cant_post';
    const comment = f.comment === null ? null : placeOf(f.post, f.comment)!;
    if (comment !== null && !other.comments.has(comment)) return 'cant_comment';
    const fate = fates.get(f.post);
    if (side === 'now' && fate === 'new') return 'new_post';
    if (side === 'before' && fate === 'gone') return 'gone_not_returned';
    if (side === 'before' && fate === 'window') return 'gone_window';
    if (fate !== 'same' && fate !== 'edited') return 'cant_post';

    const textOf = (of: SideFacts) => (comment === null ? of.posts.get(f.post!) : of.comments.get(comment));
    const own = textOf(sides[side])!;
    const theirs = textOf(other);
    // The passage was edited in or out only where the quote stands in one text and not in the other.
    const edited = own !== theirs && stands(f.quote, own);
    if (edited && !stands(f.quote, theirs)) return side === 'now' ? 'new_edited' : 'gone_edited';
    // An edited post that still says what was found: nothing about it changed.
    if (edited && side === 'before') return 'known';
    if (other.read.has(f.post)) return 'differently';
    if (other.unanswered.has(f.post)) return 'cant_unread';
    if (!other.kept.has(f.post)) return side === 'now' ? 'new_kept' : 'gone_not_kept';
    return 'cant_unread';
  }
}
