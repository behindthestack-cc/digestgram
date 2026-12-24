import { describe, expect, it } from 'vitest';
import { entriesOf, type SetComment } from '../src/server/readers/entries.js';
import { ENTRY_COMMENT_CHARS, ENTRY_COMMENTS, PART_COMMENTS, PART_POSTS } from '../src/server/readers/limits.js';
import { halfway, postEntry, splitParts, type ReaderPost } from '../src/server/readers/split.js';

/**
 * Posts with their comments as readers get them (#125): every comment of the set that has words is asked
 * about exactly once, always with its post in full and with the comment it answers, or the note why not.
 */

const limits = { partChars: 12_000, entryComments: ENTRY_COMMENTS, entryCommentChars: ENTRY_COMMENT_CHARS };

const post = (id: number, text = `Post ${id}`): ReaderPost => ({ postId: id, channelTgId: '1', msgId: id, channel: 'C', date: 1_760_000_000 + id, text });

const comment = (msgId: number, more: Partial<SetComment> = {}): SetComment => ({
  msgId,
  date: 1_760_000_100 + msgId,
  text: `comment ${msgId}`,
  replyTo: null,
  sender: 'commenter',
  commenter: msgId % 7,
  context: false,
  ...more,
});

/** A small generator with a seed, so that a failure can be repeated. */
function random(seed: number) {
  let s = seed;
  return (n: number) => ((s = (s * 48271) % 2147483647), s % n);
}

function generated(seed: number) {
  const r = random(seed);
  const posts = Array.from({ length: 1 + r(12) }, (_, i) => post(i + 1, `P${i} ${'word '.repeat(r(3) === 0 ? r(3000) : r(30))}`));
  const comments = new Map<number, SetComment[]>();
  for (const p of posts) {
    if (r(3) === 0) continue;
    const count = r(4) === 0 ? 90 + r(60) : r(12);
    comments.set(
      p.postId,
      Array.from({ length: count }, (_, i) => {
        const msgId = 10 + i * 2;
        const kind = r(10);
        return comment(msgId, {
          text: r(12) === 0 ? '' : r(20) === 0 ? `long ${msgId} ${'x'.repeat(5000 + r(9000))}` : `c ${p.postId}/${msgId} ${'y'.repeat(r(200))}`,
          // Also answers to a comment that was never read (an odd number), and to one of far back.
          replyTo: r(3) === 0 ? null : r(6) === 0 ? msgId - 1 : i === 0 ? null : 10 + r(i) * 2,
          sender: kind === 0 ? 'channel' : kind === 1 ? 'bot' : kind === 2 ? 'admin' : 'commenter',
          commenter: kind > 2 ? r(6) : null,
          context: r(15) === 0,
        });
      }),
    );
  }
  return { posts, comments };
}

const asked = (comments: SetComment[]) => comments.filter((c) => !c.context && c.text.trim()).map((c) => c.msgId);

describe('the entries of posts with comments', () => {
  it('ask about every comment exactly once, with its post in full and what it answers', () => {
    let atLeastThreeParts = false;
    for (let seed = 1; seed <= 150; seed++) {
      const { posts, comments } = generated(seed);
      const entries = entriesOf(posts, comments, limits);
      const parts = splitParts(entries, { partChars: limits.partChars, partPosts: PART_POSTS, partComments: PART_COMMENTS });
      expect(parts.flat()).toHaveLength(entries.length);
      for (const p of posts) {
        const own = parts.flat().filter((e) => e.postId === p.postId);
        const all = comments.get(p.postId) ?? [];
        const stored = new Map(all.map((c) => [c.msgId, c]));
        expect(own.every((e) => e.text === p.text)).toBe(true);
        expect(own.slice(1).every((e) => e.repeated)).toBe(true);
        expect(own[0]!.repeated).toBeUndefined();
        const about = own.flatMap((e) => (e.comments ?? []).filter((c) => !c.context).map((c) => c.msgId));
        expect(about, `seed ${seed}`).toEqual(asked(all));
        for (const e of own) {
          const list = e.comments ?? [];
          expect(list.map((c) => c.msgId)).toEqual([...list.map((c) => c.msgId)].sort((a, b) => a - b));
          expect(list.filter((c) => !c.context).length).toBeLessThanOrEqual(ENTRY_COMMENTS);
          for (const c of list) {
            const { replyTo, text } = stored.get(c.msgId)!;
            expect(c.text).toBe(text);
            if (c.context) continue;
            const answered = replyTo === null ? null : stored.get(replyTo);
            if (answered === null) expect(c.answers).toBeUndefined();
            else if (answered === undefined) expect(c.answers).toBe('not_read');
            else if (!answered.text.trim()) expect(c.answers).toBe('no_words');
            else expect(list[(c.answers as number) - 1]?.msgId, `seed ${seed} ${c.msgId}`).toBe(replyTo);
          }
        }
        if (own.length >= 3) atLeastThreeParts ||= new Set(parts.flatMap((part, i) => (part.some((e) => e.postId === p.postId) ? [i] : []))).size >= 3;
      }
      for (const part of parts) {
        expect(part.flatMap((e) => (e.comments ?? []).filter((c) => !c.context)).length).toBeLessThanOrEqual(PART_COMMENTS);
        // Halving a part cuts between entries, so it keeps all of it.
        if (part.length > 1) {
          const at = halfway(part, { from: 0, to: part.length });
          expect(at).toBeGreaterThan(0);
          expect(at).toBeLessThan(part.length);
        }
      }
    }
    expect(atLeastThreeParts).toBe(true);
  });

  it('send a comment longer than an entry holds whole, alone with its post', () => {
    const long = 'z'.repeat(30_000);
    const entries = entriesOf([post(1)], new Map([[1, [comment(1), comment(2, { text: long }), comment(3)]]]), limits);
    expect(entries.map((e) => e.comments!.map((c) => c.msgId))).toEqual([[1], [2], [3]]);
    expect(entries[1]!.comments![0]!.text).toBe(long);
  });

  it('number the commenters within their post, the same in every entry, and name the others', () => {
    const all = [
      comment(1, { commenter: 900 }),
      comment(2, { commenter: 41 }),
      comment(3, { sender: 'channel', commenter: null }),
      comment(4, { commenter: 900, replyTo: 2 }),
      comment(5, { sender: 'admin', commenter: null }),
      comment(6, { sender: 'bot', commenter: null }),
    ];
    const entries = entriesOf([post(1), post(2)], new Map([[1, all], [2, [comment(9, { commenter: 41 })]]]), { ...limits, entryComments: 2 });
    expect(entries.filter((e) => e.postId === 1).flatMap((e) => e.comments!.filter((c) => !c.context).map((c) => c.by))).toEqual([
      'commenter 1',
      'commenter 2',
      'the channel',
      'commenter 1',
      'an anonymous admin',
      'a bot',
    ]);
    // Under another post the same account starts from one again, so that no request joins the two.
    expect(entries.find((e) => e.postId === 2)!.comments![0]!.by).toBe('commenter 1');
  });

  it('are sent with what each comment is, and nothing about its writer but that', () => {
    const [entry] = entriesOf([post(1)], new Map([[1, [comment(4, { commenter: 77 }), comment(8, { replyTo: 4, commenter: 77 }), comment(9, { replyTo: 3 })]]]), limits);
    expect(postEntry(entry!, 1)).toEqual({
      post: 1,
      channel: 'C',
      date: expect.any(String),
      text: 'Post 1',
      comments: [
        { comment: 1, by: 'commenter 1', date: expect.any(String), text: 'comment 4' },
        { comment: 2, by: 'commenter 1', date: expect.any(String), answers: 1, text: 'comment 8' },
        { comment: 3, by: 'commenter 2', date: expect.any(String), answers: 'a comment that wasn’t read', text: 'comment 9' },
      ],
    });
  });

  it('leave a post without comments as it was', () => {
    expect(entriesOf([post(1)], new Map(), limits)).toEqual([post(1)]);
    expect(entriesOf([post(1)], new Map([[1, [comment(1, { text: ' ' })]]]), limits)).toEqual([post(1)]);
  });
});
