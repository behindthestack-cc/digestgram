import { describe, expect, it } from 'vitest';
import { checkAnswer } from '../src/server/questions/answer.js';
import { entriesOf, type SetComment } from '../src/server/readers/entries.js';
import type { ReaderPost } from '../src/server/readers/split.js';

/** Which text a quote is of (#125): never one that doesn't hold it. The reader's answer is untrusted. */

const post: ReaderPost = { postId: 7, channelTgId: '1', msgId: 1, channel: 'C', date: 1_760_000_000, text: 'The pier is closed until spring. Shame on all of us.' };
const comment = (msgId: number, text: string, more: Partial<SetComment> = {}): SetComment => ({
  msgId,
  date: 1_760_000_000 + msgId,
  text,
  replyTo: null,
  sender: 'commenter',
  commenter: msgId,
  context: false,
  ...more,
});
const comments = [
  comment(11, 'They should open the pier now, nobody asked the fishers.'),
  comment(12, 'Exactly right. Shame on the council.', { replyTo: 11 }),
  comment(13, 'The boats have nowhere to go.'),
  comment(14, 'The boats have nowhere to go.'),
];
const entry = entriesOf([post], new Map([[7, comments]]), { partChars: 12_000, entryComments: 40, entryCommentChars: 4000 })[0]!;

/** The one finding the check makes of what a reader said. */
async function check(finding: { comment?: unknown; quote: string; translation?: string; values?: object }) {
  const checked = await checkAnswer(
    { findings: [{ post: 1, translation: 'T', values: {}, ...finding }] },
    { columns: [{ name: 'why', description: '', type: 'text', values: [] }], posts: [entry], comments: true },
  );
  if (!checked.ok) throw new Error(checked.reason);
  const [row] = checked.rows;
  return { of: row!.commentMsgId ?? 'post', verified: row!.verified, reason: row!.reason, row: row! };
}

describe('a finding of a post with comments', () => {
  it('is of the text that was named, where the quote is there', async () => {
    expect(await check({ quote: 'The pier is closed' })).toMatchObject({ of: 'post', verified: true });
    expect(await check({ comment: 1, quote: 'open the pier now' })).toMatchObject({ of: 11, verified: true });
    // The same words in two comments: the one that was named has them.
    expect(await check({ comment: 4, quote: 'nowhere to go' })).toMatchObject({ of: 14, verified: true });
  });

  it('goes to the one other text that holds the quote word for word', async () => {
    // A comment's words given to the post, to another comment, and to a comment that isn't there.
    expect(await check({ quote: 'nobody asked the fishers' })).toMatchObject({ of: 11, verified: true });
    expect(await check({ comment: 2, quote: 'nobody asked the fishers' })).toMatchObject({ of: 11, verified: true });
    expect(await check({ comment: 99, quote: 'until spring' })).toMatchObject({ of: 'post', verified: true });
    // The post's words given to a comment.
    expect(await check({ comment: 1, quote: 'closed until spring' })).toMatchObject({ of: 'post', verified: true });
  });

  it('is unverified where several other texts hold the quote, or one only nearly', async () => {
    // “Shame on” stands in the post and in the second comment, not in the first.
    expect(await check({ comment: 1, quote: 'Shame on' })).toMatchObject({ verified: false });
    expect(await check({ comment: 1, quote: 'nowhere to go' })).toMatchObject({ verified: false });
    expect(await check({ comment: 3, quote: 'The boats have no place to go anywhere today' })).toMatchObject({ of: 13, verified: false });
    expect(await check({ comment: 1, quote: 'words nobody wrote' })).toMatchObject({ of: 11, verified: false, reason: 'not_in_comment' });
  });

  it('never says “commenter 3” in a value or a translation', async () => {
    const { row } = await check({ comment: 2, quote: 'Exactly right', translation: 'Commenter 2 is right', values: { why: 'agrees with commenter #1 and комментатор 4' } });
    expect(row.translation).toBe('a commenter is right');
    expect(row.values).toEqual([{ value: 'agrees with a commenter and a commenter' }]);
  });

  it('is one finding when a repeated text gives it twice', async () => {
    const checked = await checkAnswer(
      { findings: [1, 2].map(() => ({ post: 1, comment: 1, quote: 'open the pier now', translation: 'T', values: {} })) },
      { columns: [], posts: [entry], comments: true },
    );
    expect(checked.ok && checked.rows).toHaveLength(1);
  });
});
