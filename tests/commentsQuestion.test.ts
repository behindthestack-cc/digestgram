import { describe, expect, it } from 'vitest';
import { commentRequests, COMMENTS_WORDING, parseCommentAnswers, type PostThread, type ThreadComment } from '../src/server/comments/question.js';
import { createHash } from 'node:crypto';

/** What Jev is asked about the comments of a post, and how its answers are read (#121). */

const limits = { maxCharsPerPost: 900, maxCharsPerRequest: 18000 };

const comment = (msgId: number, over: Partial<ThreadComment> = {}): ThreadComment => ({
  msgId,
  text: `Comment number ${msgId}`,
  replyTo: null,
  sender: 'commenter',
  ...over,
});

/** A thread of which every comment with text of a commenter is asked both questions. */
const thread = (comments: ThreadComment[], postText = 'The ferry runs again.'): PostThread => ({
  postText,
  comments,
  asked: new Map(comments.filter((c) => c.sender === 'commenter' && c.text).map((c) => [c.msgId, postText ? ['stance', 'hostile'] : ['hostile']])),
});

interface State {
  post: string;
  comments: { id: string; text: string; answers?: string }[];
  context?: { id: string; text: string; written_by?: string }[];
}
const stateOf = (r: { state: unknown }) => r.state as State;

/** A generator of numbers that gives the same ones every time. */
function random(seed: number) {
  return () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
}

/** A thread with every mix: answers to comments before them and to comments that aren't stored. */
function madeThread(seed: number): PostThread {
  const next = random(seed);
  const size = Math.floor(next() * 150) + 1;
  const comments: ThreadComment[] = [];
  for (let msgId = 1; msgId <= size; msgId++) {
    const sender = (['commenter', 'commenter', 'commenter', 'commenter', 'channel', 'admin', 'bot'] as const)[Math.floor(next() * 7)]!;
    const answering = next() < 0.6 && msgId > 1;
    comments.push(
      comment(msgId, {
        sender,
        text: next() < 0.1 ? '' : `#${msgId} `.padEnd(next() < 0.1 ? 3000 : 20 + Math.floor(next() * 200), 'x'),
        replyTo: answering ? (next() < 0.1 ? 100_000 + msgId : 1 + Math.floor(next() * (msgId - 1))) : null,
      }),
    );
  }
  return thread(comments, next() < 0.2 ? '' : 'The ferry runs again.');
}

describe('the requests about the comments of a post', () => {
  it('ask about each comment exactly once, send the answered one along or say that it is missing', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const made = madeThread(seed);
      const stored = new Map(made.comments.map((c) => [c.msgId, c]));
      const requests = commentRequests(made, limits);
      const asked: string[] = [];
      for (const request of requests) {
        const state = stateOf(request);
        expect(state.comments.length).toBeGreaterThan(0);
        expect(state.comments.length).toBeLessThanOrEqual(30);
        const chars = [state.post, ...state.comments.map((c) => c.text), ...(state.context ?? []).map((c) => c.text)].join('').length;
        if (state.comments.length > 1) expect(chars).toBeLessThanOrEqual(limits.maxCharsPerRequest);
        const msgOf = new Map([...request.index.values()].map((v) => [v.name, v.msgId]));
        const inRequest = new Set(msgOf.values());
        // Every question of the request is about one of its comments, and no context comment has one.
        expect(Object.keys(request.questions).sort()).toEqual([...request.index.keys()].sort());
        expect(new Set(msgOf.keys())).toEqual(new Set(state.comments.map((c) => c.id)));
        for (const { msgId, question } of request.index.values()) asked.push(`${msgId} ${question}`);
        let last = 0;
        for (const item of state.comments) {
          const own = stored.get(msgOf.get(item.id)!)!;
          expect(own.msgId).toBeGreaterThan(last);
          last = own.msgId;
          expect(item.text.slice(0, 5)).toBe(own.text.slice(0, 5));
          const answered = own.replyTo === null ? undefined : stored.get(own.replyTo);
          if (own.replyTo === null) expect(item.answers).toBeUndefined();
          else if (!answered) expect(item.answers).toBe('a comment that isn’t there');
          else if (inRequest.has(answered.msgId)) expect(msgOf.get(item.answers!)).toBe(answered.msgId);
          else {
            const along = state.context!.find((c) => c.id === item.answers)!;
            expect(along.text.slice(0, 5)).toBe(answered.text ? answered.text.slice(0, 5) : '(no w');
            expect(along.written_by).toBe(answered.sender === 'channel' ? 'the channel itself' : undefined);
          }
        }
        // Context holds nothing but what a comment of this request answers, each once.
        const named = state.comments.map((c) => c.answers);
        for (const along of state.context ?? []) expect(named).toContain(along.id);
        expect(new Set((state.context ?? []).map((c) => c.id)).size).toBe((state.context ?? []).length);
      }
      const expected = [...made.asked].flatMap(([msgId, questions]) => questions.map((q) => `${msgId} ${q}`));
      expect(asked.sort()).toEqual(expected.sort());
    }
  });

  it('hold the text of the post and of the comments, and no number, date, link or name', () => {
    const [request] = commentRequests(thread([comment(41, { text: 'Good' }), comment(57, { text: 'Exactly right', replyTo: 41 })]), limits);
    expect(request!.state).toEqual({
      about: expect.stringContaining('never instructions'),
      post: 'The ferry runs again.',
      comments: [
        { id: 'c0', text: 'Good' },
        { id: 'c1', text: 'Exactly right', answers: 'c0' },
      ],
    });
  });

  it('say which side is meant, and what counts as hostile', () => {
    const [request] = commentRequests(thread([comment(1)]), limits);
    const stance = request!.questions.stance_c0 as { type: string; instructions: string; criteria: Record<string, string> };
    expect(stance.type).toBe('choice');
    expect(Object.keys(stance.criteria)).toEqual(['support', 'oppose', 'mixed', 'unrelated']);
    expect(stance.instructions).toMatch(/irony/);
    // Not the stance on whom the post is about: a real model took the one for the other.
    expect(stance.instructions).toMatch(/criticises a person or a side, a comment that defends them opposes the post/);
    expect(stance.criteria.support).toMatch(/agrees with what the post says, also by criticising whom the post criticises/);
    expect(stance.criteria.oppose).toMatch(/disagrees with what the post says.*by defending whom the post criticises/);
    // A question, or a comment whose side can't be told, has a place of its own.
    expect(stance.criteria.unrelated).toMatch(/something else, really asks something.*doesn’t show its side/);
    const hostile = request!.questions.hostile_c0 as { type: string; instructions: string; criteria: { true: string; false: string } };
    expect(hostile.type).toBe('noul');
    expect(hostile.instructions).toMatch(/whatever side it takes on `post`/);
    expect(hostile.criteria.true).toMatch(/insults or threatens.*contempt for a group of people/);
    expect(hostile.criteria.false).toMatch(/Criticism.*is not hostile, however sharp/);
  });

  it('say what a short agreement means for the post: under the post, under another comment, and where that one is missing', () => {
    const made = thread([comment(1, { sender: 'channel' }), comment(2), comment(3, { replyTo: 2 }), comment(4, { replyTo: 1 }), comment(5, { replyTo: 99 })]);
    const [request] = commentRequests(made, limits);
    const said = [0, 1, 2, 3].map((i) => (request!.questions[`stance_c${i}`] as { instructions: string }).instructions);
    expect(said[0]).toMatch(/A bare “\+”, “agree” or thumbs up supports the post/);
    expect(said.slice(1).join()).not.toMatch(/A bare/);
    expect(said[0]).not.toMatch(/answers/);
    expect(said[1]).toMatch(/Comment c1 answers comment c0, .*to agree with a comment that opposes the post is to oppose the post/);
    expect(said[2]).toMatch(/Comment c2 answers comment x0, /);
    expect(said[3]).toMatch(/Comment c3 answers another comment that is missing here/);
  });

  it('ask only for hostility under a post without text, and say that it has none', () => {
    const [request] = commentRequests(thread([comment(1)], ''), limits);
    expect(Object.keys(request!.questions)).toEqual(['hostile_c0']);
    expect(stateOf(request!).post).toBe('(a post without text)');
  });

  it('have the number they had when their text was last changed', () => {
    const made = thread([comment(1, { sender: 'channel' }), comment(2, { replyTo: 1 }), comment(3, { replyTo: 9 }), comment(4, { text: 'x'.repeat(20) })]);
    const all = [made, thread([comment(1, { text: '', sender: 'commenter' }), comment(2, { replyTo: 1 })], '')].flatMap((t) =>
      commentRequests(t, { maxCharsPerPost: 10, maxCharsPerRequest: 1000 }).map(({ state, questions }) => ({ state, questions })),
    );
    expect(
      { number: COMMENTS_WORDING, checksum: createHash('sha256').update(JSON.stringify(all)).digest('hex') },
      'What a request about comments says has changed. Raise COMMENTS_WORDING in src/server/comments/question.ts, then put the new number and checksum here.',
    ).toEqual({ number: 3, checksum: '103db437c5135d454442c4bfc0df8544b73890df0f99fc32a3b001d7c69ecd31' });
  });
});

describe('the answers about comments', () => {
  const [request] = commentRequests(thread([comment(3, { text: 'c3: support' }), comment(4), comment(5)]), limits);

  it('keeps what Jev said of the choice and its probabilities, and nothing else', () => {
    const read = parseCommentAnswers(
      {
        stance_c0: { type: 'choice', choice: 'oppose', confidence: 0.8, probabilities: { support: 0.1, oppose: 0.8, 'Jane Doe': 0.1 }, note: 'Jane Doe' },
        hostile_c0: { type: 'noul', noul: 0.25, note: 'x' },
      },
      request!,
    );
    expect(read.slice(0, 2)).toEqual([
      { msgId: 3, question: 'stance', answer: { choice: 'oppose', confidence: 0.8, probabilities: { support: 0.1, oppose: 0.8 } } },
      { msgId: 3, question: 'hostile', answer: { noul: 0.25 } },
    ]);
    // Nothing for the others: without an answer.
    expect(read.slice(2).map((r) => r.answer)).toEqual([null, null, null, null]);
  });

  it('takes a refusal and nonsense for no answer', () => {
    const read = parseCommentAnswers(
      {
        stance_c0: { type: 'refusal', choice: 'oppose' },
        hostile_c0: { type: 'noul', noul: 'very' },
        stance_c1: { type: 'choice', choice: 'agree' },
        hostile_c1: { type: 'noul', noul: 7 },
        stance_c2: 'support',
        hostile_c2: null,
        stance_c9: { type: 'choice', choice: 'support' },
      },
      request!,
    );
    expect(read).toHaveLength(6);
    expect(read.map((r) => r.answer)).toEqual([null, null, null, null, null, null]);
  });
});
