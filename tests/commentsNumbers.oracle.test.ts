import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MIN_FOR_SHARE, reactionParts } from '../src/shared/commentNumbers.js';
import type { CommentPage, CommentSetView } from '../src/shared/comments.js';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection, type SeedPost } from './helpers/commentedSelection.js';
import { fakeGateway } from './helpers/fakeGateway.js';

/**
 * The numbers of every post against a slow, plain count from the stored comments and answers, for
 * made-up sets with every mix: each stance, unrelated, comments without text, those of the channel,
 * of an anonymous admin and of a bot, posts without text, requests that failed and stances that Jev
 * wasn't sure of.
 */

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
let setId: string;
let set: CommentSetView;

const HOSTILE_FROM = 0.6;
const OWN = [
  { kind: 'yesno', words: 'calls for violence', options: [] },
  { kind: 'choice', words: 'Which word?', options: ['ok', 'слово'] },
];
/** What the app has to use, said again here. */
const SURE_FROM = 0.6;

function random(seed: number) {
  return () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
}

beforeAll(async () => {
  t = await commentsApp({ comments: { hostileFrom: HOSTILE_FROM, perPost: 1000 }, jev: { maxCharsPerRequest: 600 } });
  gateway.install();
  const next = random(7);
  const pick = <T>(of: T[]) => of[Math.floor(next() * of.length)]!;
  const posts: SeedPost[] = [1, 2, 4, 19, 20, 21, 39, 40, 41, 60, 90, 130].map((size, i) => {
    // Each post leans its own way, so that there are posts where only one of the two has 20.
    const unrelated = pick([0.05, 0.3, 0.9]);
    const comments = Array.from({ length: size }, () => ({
      sender: pick(['person', 'person', 'person', 'person', 'person', 'person', 'self', 'group', 'bot', 'channel', 'deleted'] as const),
      text:
        next() < 0.08
          ? ''
          : `${next() < 0.3 ? '[yes]' : ''} ${pick(['', '[ok]', '[слово]'])} ${next() < unrelated ? '' : pick(['[support]', '[oppose]', '[mixed]'])} ${next() < 0.25 ? '[hateful]' : ''} ${next() < 0.15 ? '[unsure]' : ''} ${pick(['ok', 'слово', 'سلام'])}`,
      replyTo: null,
    }));
    return { msgId: i + 1, comments: size, text: i % 5 === 4 ? '' : `Post ${i + 1}`, thread: { size, comments: comments as never } };
  });
  const { selectionId } = await seedSelection(t.fake, [{ username: 'harbour', tgId: '100', posts }]);
  gateway.fail = (n) => (n % 7 === 3 ? 400 : null);
  // Some answers are nonsense, so that one question of a comment has an answer and the other none.
  // And some come without a confidence, or with nothing that says how sure Jev was.
  const odd = (a: any) => {
    const dice = next();
    if (dice < 0.03) return { type: 'refusal' };
    if (dice < 0.1) return { ...a, confidence: undefined };
    return dice < 0.13 ? { ...a, confidence: undefined, probabilities: undefined } : a;
  };
  gateway.answer = (answers) => Object.fromEntries(Object.entries(answers).map(([name, a]) => [name, odd(a)]));
  ({ setId, set } = await t.fetchComments(selectionId, { questions: OWN }));
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

interface Plain {
  msgId: number;
  asked: boolean;
  judged: boolean;
  without: boolean;
  /** 'unsure' where Jev wasn't sure enough. */
  stance: string | null;
  hostile: boolean | null;
}

/** Every comment of a post, read from the database one by one. */
function plainly(postId: number): { comments: Plain[]; stored: number; postHasText: boolean } {
  const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'), { readOnly: true });
  try {
    const postHasText = String(d.prepare('SELECT text FROM collection_posts WHERE id = ?').get(postId)!.text).trim() !== '';
    const rows = d.prepare('SELECT msg_id, text, sender FROM comments WHERE set_id = ? AND post_id = ?').all(setId, postId);
    const comments = rows.map((c): Plain => {
      const asked = c.sender === 'commenter' && String(c.text).trim() !== '';
      const answer = (question: string) => {
        const row = d
          .prepare('SELECT answer FROM comment_answers WHERE set_id = ? AND post_id = ? AND msg_id = ? AND question = ?')
          .get(setId, postId, c.msg_id!, question);
        return row?.answer ? JSON.parse(String(row.answer)) : null;
      };
      const said = asked && postHasText ? answer('stance') : null;
      const sure = said && (said.confidence !== undefined ? said.confidence : said.probabilities ? said.probabilities[said.choice] : 0);
      const stance = said && (sure >= SURE_FROM ? said.choice : 'unsure');
      const noul = asked ? (answer('hostile')?.noul ?? null) : null;
      return {
        msgId: Number(c.msg_id),
        asked,
        judged: stance !== null || noul !== null,
        without: asked && (noul === null || (postHasText && stance === null)),
        stance,
        hostile: noul === null ? null : noul >= HOSTILE_FROM,
      };
    });
    return { comments, stored: rows.length, postHasText };
  } finally {
    d.close();
  }
}

describe('the numbers of each post', () => {
  it('are those counted from the stored answers', () => {
    let failed = 0;
    let unsure = 0;
    for (const post of set.posts) {
      const { comments, stored } = plainly(post.postId);
      const count = (test: (c: Plain) => boolean) => comments.filter(test).length;
      expect(post.reaction, `post ${post.msgId}`).toMatchObject({
        comments: stored,
        judged: count((c) => c.judged),
        support: count((c) => c.stance === 'support'),
        oppose: count((c) => c.stance === 'oppose'),
        mixed: count((c) => c.stance === 'mixed'),
        unrelated: count((c) => c.stance === 'unrelated'),
        unsure: count((c) => c.stance === 'unsure'),
        hostile: count((c) => c.hostile === true),
        hostileOf: count((c) => c.hostile !== null),
        without: count((c) => c.without),
        open: 0,
      });
      const { noText, channel, admin, bot, judged, without } = post.reaction;
      expect(noText + channel + admin + bot).toBe(count((c) => !c.asked));
      expect(judged + without).toBeGreaterThanOrEqual(count((c) => c.asked));
      failed += without;
      unsure += post.reaction.unsure;
    }
    expect(failed).toBeGreaterThan(0);
    expect(unsure).toBeGreaterThan(0);
  });

  it('show percentages from 20 comments of their own denominator on, and shares that add up to 100', () => {
    const kinds = new Set<string>();
    for (const post of set.posts) {
      const { comments } = plainly(post.postId);
      const stanceOf = comments.filter((c) => c.stance).length;
      const hostileOf = comments.filter((c) => c.hostile !== null).length;
      const parts = reactionParts(post.reaction);
      const stances = parts.filter((p) => p.key !== 'hostile');
      for (const p of stances) expect(p.percent !== null, `post ${post.msgId} ${p.key}`).toBe(stanceOf >= MIN_FOR_SHARE);
      if (stanceOf >= MIN_FOR_SHARE) expect(stances.reduce((n, p) => n + p.percent!, 0)).toBe(100);
      const hostile = parts.find((p) => p.key === 'hostile');
      if (hostile) expect(hostile.percent !== null).toBe(hostileOf >= MIN_FOR_SHARE);
      kinds.add(`${stanceOf >= MIN_FOR_SHARE} ${hostileOf >= MIN_FOR_SHARE}`);
    }
    // Posts with counts only, with percentages only, and (without text) with one for the hostile ones alone.
    for (const kind of ['false false', 'false true', 'true true']) expect(kinds).toContain(kind);
  });

  it('show behind each number as many comments as it says', async () => {
    for (const post of set.posts) {
      const { comments } = plainly(post.postId);
      const behind: Record<string, (c: Plain) => boolean> = {
        support: (c) => c.stance === 'support',
        oppose: (c) => c.stance === 'oppose',
        mixed: (c) => c.stance === 'mixed',
        unrelated: (c) => c.stance === 'unrelated',
        unsure: (c) => c.stance === 'unsure',
        hostile: (c) => c.hostile === true,
        without: (c) => c.without,
      };
      for (const [show, test] of Object.entries(behind)) {
        const got: number[] = [];
        let before: number | null = null;
        do {
          const { body }: { body: CommentPage } = await t.json('GET', `/api/comments/${setId}/posts/${post.postId}?show=${show}${before === null ? '' : `&before=${before}`}`);
          got.push(...body.comments.map((c) => c.msgId));
          before = body.next;
        } while (before !== null);
        expect(got, `post ${post.msgId} ${show}`).toEqual(comments.filter(test).map((c) => c.msgId).sort((a, b) => b - a));
      }
    }
  });

  it('of the user’s questions are those counted from the stored answers, and behind each stand as many', async () => {
    const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'), { readOnly: true });
    const rows = d
      .prepare(
        `SELECT c.post_id, c.msg_id, a.question, a.answer FROM comments c
         LEFT JOIN comment_answers a ON a.set_id = c.set_id AND a.post_id = c.post_id AND a.msg_id = c.msg_id
         WHERE c.set_id = ? AND c.sender = 'commenter' AND trim(c.text) <> ''`,
      )
      .all(setId) as { post_id: number; msg_id: number; question: string | null; answer: string | null }[];
    d.close();
    let answeredAll = 0;
    let withoutAll = 0;
    for (const post of set.posts) {
      const ofPost = rows.filter((r) => r.post_id === post.postId);
      const asked = new Set(ofPost.map((r) => r.msg_id));
      expect(post.own.map((o) => o.id)).toEqual(set.questions.map((q) => q.id));
      for (const [i, question] of set.questions.entries()) {
        const behind: Record<string, number[]> = Object.fromEntries([...question.values.map((v) => v.key), 'without'].map((k) => [k, []]));
        const given = ofPost.filter((r) => r.question === question.id);
        for (const r of given) {
          const a = r.answer ? JSON.parse(r.answer) : null;
          behind[!a ? 'without' : question.kind === 'yesno' ? (a.noul >= 0.5 ? 'yes' : 'no') : a.option]!.push(r.msg_id);
        }
        const { without, ...counted } = behind;
        const answered = given.length - without!.length;
        answeredAll += answered;
        withoutAll += without!.length;
        expect(post.own[i], `post ${post.msgId} ${question.words}`).toEqual({
          id: question.id,
          answered,
          without: without!.length,
          open: asked.size - given.length,
          counts: Object.fromEntries(Object.entries(counted).map(([k, ids]) => [k, ids.length])),
        });
        for (const [key, ids] of Object.entries(behind)) {
          const { body } = await t.json<CommentPage>('GET', `/api/comments/${setId}/posts/${post.postId}?show=q:${question.id}:${key}`);
          expect(body.comments.map((c) => c.msgId), `post ${post.msgId} ${key}`).toEqual([...ids].sort((a, b) => b - a).slice(0, 50));
        }
      }
    }
    expect(answeredAll).toBeGreaterThan(0);
    expect(withoutAll).toBeGreaterThan(0);
  }, 60_000);
});
