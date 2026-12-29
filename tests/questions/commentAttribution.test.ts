import { describe, expect, it } from 'vitest';
import { checkAnswer } from '../../src/server/questions/answer.js';
import { entriesOf, type SetComment } from '../../src/server/readers/entries.js';
import type { ReaderPost } from '../../src/server/readers/split.js';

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
const LIMITS = { partChars: 12_000, entryComments: 40, entryCommentChars: 4000 };
const entry = entriesOf([post], new Map([[7, comments]]), LIMITS)[0]!;

type Said = { post?: number; comment?: unknown; quote: string; translation?: string; values?: object };

async function checked(findings: Said[], posts: ReaderPost[]) {
  const result = await checkAnswer(
    { findings: findings.map((f) => ({ post: 1, translation: 'T', values: {}, ...f })) },
    { columns: [{ name: 'why', description: '', type: 'text', values: [] }], posts, comments: true },
  );
  if (!result.ok) throw new Error(result.reason);
  return result.rows;
}

/** The one finding the check makes of what a reader said. */
async function check(finding: Said, of = entry) {
  const [row] = await checked([finding], [of]);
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

  it('takes a number that wasn’t given for no text, and the one that holds the quote', async () => {
    for (const comment of [0, 99, -1, 1.5, 'the second', true, {}]) {
      expect(await check({ comment, quote: 'until spring' })).toMatchObject({ of: 'post', verified: true });
      expect(await check({ comment, quote: 'nobody asked the fishers' })).toMatchObject({ of: 11, verified: true });
      // It stands in the post and in a comment: nobody knows which was meant.
      expect(await check({ comment, quote: 'Shame on' })).toMatchObject({ verified: false, reason: 'no_such_comment' });
    }
    expect(await check({ comment: '2', quote: 'Shame on' })).toMatchObject({ of: 12, verified: true });
    expect(await check({ comment: null, quote: 'Shame on' })).toMatchObject({ of: 'post', verified: true });
  });

  it('needs whole words, also for a word that many comments hold', async () => {
    const short = entriesOf([post], new Map([[7, [comment(11, 'No.'), comment(12, 'Yesterday it was open 👍'), comment(13, 'Yes'), comment(14, 'yes 👍')]]]), LIMITS)[0]!;
    expect(await check({ comment: 1, quote: 'Yes' }, short)).toMatchObject({ of: 13, verified: true });
    expect(await check({ comment: 2, quote: 'Yes' }, short)).toMatchObject({ of: 13, verified: true });
    expect(await check({ comment: 1, quote: '👍' }, short)).toMatchObject({ of: 11, verified: false });
    expect(await check({ comment: 4, quote: '👍' }, short)).toMatchObject({ of: 14, verified: true });
  });

  it('is of no comment that wasn’t chosen', async () => {
    const context = entriesOf([post], new Map([[7, [comment(11, 'Open it now.', { context: true }), comment(12, 'Exactly.', { replyTo: 11 })]]]), LIMITS)[0]!;
    expect(context.comments).toHaveLength(2);
    for (const finding of [{ comment: 1, quote: 'Open it now' }, { comment: 2, quote: 'Open it now' }, { comment: 1, quote: 'words nobody wrote' }]) {
      expect(await checked([finding], [context])).toEqual([]);
    }
    expect(await check({ comment: 2, quote: 'Exactly' }, context)).toMatchObject({ of: 12, verified: true });
  });

  it('has no number of a commenter in a value or a translation, nor in words it quotes from nowhere', async () => {
    const { row } = await check({ comment: 2, quote: 'Exactly right', translation: 'Commenter 2 is right', values: { why: 'agrees with commenter #1 and комментатор 4' } });
    expect(row.translation).toBe('Commenter is right');
    expect(row.values).toEqual([{ value: 'agrees with commenter and комментатор' }]);
    expect((await check({ comment: 2, quote: 'commenter 3 is right' })).row.quote).toBe('commenter is right');
  });

  it('is one finding where an entry gives it twice', async () => {
    const twice = { comment: 1, quote: 'open the pier now' };
    expect(await checked([twice, twice], [entry])).toHaveLength(1);
    // Two things said of one passage are two.
    expect(await checked([twice, { ...twice, translation: 'Other' }], [entry])).toHaveLength(2);
  });

  it('is one finding where two entries of a post give it in other words', async () => {
    const again = { ...entry, repeated: true as const };
    const rows = await checked(
      [
        { quote: 'The pier is closed', translation: 'closed' },
        { quote: 'The pier is closed', translation: 'shut' },
        { post: 2, quote: 'The pier is closed', translation: 'not open' },
        { post: 2, comment: 3, quote: 'nowhere to go' },
      ],
      [entry, again],
    );
    expect(rows.map((r) => [r.commentMsgId ?? 'post', r.translation])).toEqual([
      ['post', 'closed'],
      ['post', 'shut'],
      [13, 'T'],
    ]);
  });
});
