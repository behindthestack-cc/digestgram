// Every finding of two analyses into exactly one group (#164), by code, from what is known of its
// post on both sides. Nothing is new or gone that a limit, another walk, a post that wasn't read or
// a model's other reading could explain.

import { matchFindings, SHARED_WORDS, wordsOf, type Matchable, type NewsGroup } from '../../shared/findingNews.js';
import { normalise } from '../../shared/normalise.js';
import { numbersOf } from '../../shared/numbersOf.js';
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

/** What is asked of two versions of a text. Each text is read once, however many findings it has. */
class Versions {
  private texts = new Map<string, string>();
  private numbers = new Map<string, Set<string>>();

  private holds(text: string, part: string): boolean {
    let as = this.texts.get(text);
    if (as === undefined) this.texts.set(text, (as = normalise(text)));
    return as.includes(normalise(part).trim());
  }

  private numbersIn(text: string): Set<string> {
    let found = this.numbers.get(text);
    if (!found) this.numbers.set(text, (found = numbersOf(text)));
    return found;
  }

  /**
   * Whether a quote stands in a text. One that reaches from a sentence that stands there into one
   * that doesn't is judged by the larger part: where a reader cut its quote says nothing about an edit.
   */
  stands(quote: string, text: string): boolean {
    if (text.includes(quote) || this.holds(text, quote)) return true;
    const words = (parts: string[]) => parts.reduce((n, part) => n + wordsOf(part).length, 0);
    const sentences = quote.split(SENTENCE_END);
    return sentences.length > 1 && words(sentences.filter((s) => this.holds(text, s))) >= SHARED_WORDS * words(sentences);
  }

  /** Whether a number of this passage of a text stands nowhere in its other version: “12 people” became “40 people”. */
  numberGone(passage: string, own: string, other: string): boolean {
    for (const n of numbersOf(passage)) if (this.numbersIn(own).has(n) && !this.numbersIn(other).has(n)) return true;
    return false;
  }

  /** The whole sentences of a text that a quote is from. */
  sentencesOf(quote: string, text: string): string {
    return text
      .split(SENTENCE_END)
      .filter((s) => this.holds(s, quote) || quote.split(SENTENCE_END).some((part) => wordsOf(part).length > 0 && this.holds(s, part)))
      .join('\n');
  }
}

export function groupFindings(
  before: NewsFinding[],
  now: NewsFinding[],
  sides: { before: SideFacts; now: SideFacts },
  fates: ReadonlyMap<string, Fate>,
): { before: Map<number, Mark>; now: Map<number, Mark> } {
  const marks = { before: new Map<number, Mark>(), now: new Map<number, Mark>() };
  const versions = new Versions();
  /** Findings that would have a counterpart if no number had changed. */
  const parted = new Set<NewsFinding>();
  const textOf = (f: NewsFinding, side: 'before' | 'now') => (f.post === null ? undefined : f.comment === null ? sides[side].posts.get(f.post) : sides[side].comments.get(f.place!));
  const edited = (f: NewsFinding) => {
    const [was, is] = [textOf(f, 'before'), textOf(f, 'now')];
    return was !== undefined && is !== undefined && was !== is ? { was, is } : null;
  };
  const pairs = matchFindings(before, now, (a, b) => {
    const text = edited(a);
    if (!text || !(versions.numberGone(a.quote, text.was, text.is) || versions.numberGone(b.quote, text.is, text.was))) return false;
    parted.add(a).add(b);
    return true;
  });
  for (const [a, b] of pairs) {
    const group = edited(a) ? 'known_edited' : 'known';
    marks.before.set(a.number, { group, same: b.number });
    marks.now.set(b.number, { group, same: a.number });
  }
  for (const f of before) if (!marks.before.has(f.number)) marks.before.set(f.number, { group: alone(f, 'before') });
  for (const f of now) if (!marks.now.has(f.number)) marks.now.set(f.number, { group: alone(f, 'now') });
  return marks;

  /** The group of a finding that the other analysis has no counterpart of. */
  function alone(f: NewsFinding, side: 'before' | 'now'): NewsGroup {
    const other = sides[side === 'now' ? 'before' : 'now'];
    if (f.post === null) return 'cant_post';
    if (f.comment !== null && !other.comments.has(f.place!)) return 'cant_comment';
    const fate = fates.get(f.post);
    if (side === 'now' && fate === 'new') return 'new_post';
    if (side === 'before' && fate === 'gone') return 'gone_not_returned';
    if (side === 'before' && fate === 'window') return 'gone_window';
    if (fate !== 'same' && fate !== 'edited') return 'cant_post';

    const text = edited(f);
    if (text) {
      const [own, theirs] = side === 'now' ? [text.is, text.was] : [text.was, text.is];
      // Of one that lost its counterpart to a number the whole sentence counts: a reader may have quoted it without.
      const passage = parted.has(f) ? `${f.quote}\n${versions.sentencesOf(f.quote, own)}` : f.quote;
      const stood = versions.stands(f.quote, own);
      // The passage was edited in or out only where it stands in one text and not in the other.
      if (versions.numberGone(passage, own, theirs) || (stood && !versions.stands(f.quote, theirs))) return side === 'now' ? 'new_edited' : 'gone_edited';
      // An edited post that still says what was found: nothing about it changed.
      if (stood && side === 'before') return 'known_edited';
    }
    if (other.read.has(f.post)) return 'differently';
    if (other.unanswered.has(f.post)) return 'cant_unread';
    if (!other.kept.has(f.post)) return side === 'now' ? 'new_kept' : 'gone_not_kept';
    return 'cant_unread';
  }
}
