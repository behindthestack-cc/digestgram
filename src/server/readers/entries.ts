// Posts with their comments as readers get them (#125). An entry is a post in full with some of its
// comments; a post whose comments don't fit in one entry has several. Entries are what parts are split
// into, so that everything about parts works on them as it does on posts. A function of the posts, the
// stored comments and the limits, so that reading again gives the same entries.

import { sentLength, type EntryComment, type ReaderPost } from './split.js';

/** A stored comment of a set. */
export interface SetComment {
  msgId: number;
  /** Unix seconds. */
  date: number;
  text: string;
  /** The comment it answers; null for an answer to the post. */
  replyTo: number | null;
  sender: 'commenter' | 'channel' | 'admin' | 'bot';
  /** The collection's number of who wrote it; it never leaves the app for a model. */
  commenter: number | null;
  /** Not chosen: kept only because a chosen comment answers it. */
  context: boolean;
}

export interface EntryLimits {
  partChars: number;
  /** The most chosen comments of one entry. */
  entryComments: number;
  /** The room for comments beside a post that leaves none of a part. */
  entryCommentChars: number;
}

const OTHERS = { channel: 'the channel', admin: 'an anonymous admin', bot: 'a bot' } as const;
const hasWords = (c: SetComment): boolean => c.text.trim() !== '';

/**
 * Who wrote each comment, said within its post only: commenters are 1, 2, 3 in the order they first
 * appear there, so that no request shows that somebody wrote under two posts.
 */
function writers(comments: SetComment[]): (c: SetComment) => string {
  const numbers = numbersInPost(comments);
  return (c) => (c.sender === 'commenter' ? `commenter ${numbers.get(c.commenter!)}` : OTHERS[c.sender]);
}

/** The numbers of the commenters of one post's comments, which are given in the order of the comments. */
export function numbersInPost(comments: SetComment[]): Map<number, number> {
  const numbers = new Map<number, number>();
  for (const c of comments) if (c.commenter !== null && !numbers.has(c.commenter)) numbers.set(c.commenter, numbers.size + 1);
  return numbers;
}

/** What of a comment counts against the room of an entry. */
const length = (c: SetComment): number => c.text.length + 120;

function entriesOfPost(post: ReaderPost, stored: SetComment[], limits: EntryLimits): ReaderPost[] {
  const all = [...stored].sort((a, b) => a.msgId - b.msgId);
  const byMsg = new Map(all.map((c) => [c.msgId, c]));
  const asked = all.filter((c) => !c.context && hasWords(c));
  if (asked.length === 0) return [post];
  const by = writers(all);
  const room = Math.max(limits.partChars - sentLength(post), limits.entryCommentChars);
  /** The comment that one answers, where it can be sent along. */
  const answeredBy = (c: SetComment): SetComment | undefined => {
    const answered = c.replyTo === null ? undefined : byMsg.get(c.replyTo);
    return answered && hasWords(answered) ? answered : undefined;
  };

  const groups: { chosen: SetComment[]; held: Set<SetComment> }[] = [];
  let chars = 0;
  for (const comment of asked) {
    let group = groups.at(-1);
    const extra = () => [comment, answeredBy(comment)].filter((c): c is SetComment => c !== undefined && !group?.held.has(c));
    const more = () => extra().reduce((n, c) => n + length(c), 0);
    if (!group || group.chosen.length >= limits.entryComments || chars + more() > room) {
      groups.push((group = { chosen: [], held: new Set() }));
      chars = 0;
    }
    chars += more();
    for (const c of extra()) group.held.add(c);
    group.chosen.push(comment);
  }

  return groups.map(({ chosen, held }, i) => {
    const list = [...held].sort((a, b) => a.msgId - b.msgId);
    const places = new Map(list.map((c, at) => [c.msgId, at + 1]));
    const own = new Set(chosen);
    const comments = list.map((c): EntryComment => {
      const context = !own.has(c);
      const answered = c.replyTo === null ? undefined : byMsg.get(c.replyTo);
      // A comment that is there for context says what it answers only where that is there too.
      const answers =
        c.replyTo === null
          ? undefined
          : (places.get(c.replyTo) ?? (context ? undefined : !answered ? ('not_read' as const) : ('no_words' as const)));
      return { msgId: c.msgId, date: c.date, by: by(c), text: c.text, ...(answers === undefined ? {} : { answers }), ...(context ? { context } : {}), ...(c.context ? { unchosen: true } : {}) };
    });
    return { ...post, comments, ...(i > 0 ? { repeated: true as const } : {}) };
  });
}

export const entriesOf = (posts: ReaderPost[], comments: ReadonlyMap<number, SetComment[]>, limits: EntryLimits): ReaderPost[] =>
  posts.flatMap((post) => entriesOfPost(post, comments.get(post.postId) ?? [], limits));
