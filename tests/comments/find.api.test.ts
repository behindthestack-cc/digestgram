import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { channelsOf, findPosts, NO_FIND } from '../../src/shared/commentFind.js';
import { addReactions } from '../../src/shared/commentNumbers.js';
import type { CommentExamples, CommentSetView } from '../../src/shared/comments.js';
import { commentsApp } from '../helpers/commentsApp.js';
import type { CommentSpec } from '../helpers/fake-comments-telegram.js';
import { answerPlaces, seedSelection, type SeedPost } from '../helpers/commentedSelection.js';
import { fakeGateway } from '../helpers/fakeGateway.js';
import { urlsOf } from '../helpers/privacyOracle.js';
import { wholeApp } from '../helpers/wholeApp.js';

/**
 * Finding posts by their reaction (#123): the numbers of each channel and of the whole set, the few
 * accounts and the examples against a slow, plain count of what is stored, for a set of every
 * comment and for sets that keep answered comments beside the chosen ones.
 */

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
const WAYS = ['spread', 'newest', 'most'] as const;
const sets = new Map<string, { setId: string; set: CommentSetView }>();
let selectionId: string;

/** A comment of a person; the text carries what the fake Jev says of it. */
const by = (who: number, text: string, reactions = 0): CommentSpec => ({ sender: 'person', who, text, reactions: reactions ? [reactions] : [], replyTo: null });

function random(seed: number) {
  return () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
}

beforeAll(async () => {
  t = await commentsApp(wholeApp, { comments: { hostileFrom: 0.6, perPost: 1000 } });
  gateway.install();
  // What a mark "[c=0.95]" says is how sure Jev is.
  gateway.answer = (answers, request) => {
    const texts = new Map(request.state.comments.map((c) => [c.id, c.text]));
    for (const [name, a] of Object.entries(answers)) {
      const [question, id] = name.split('_') as [string, string];
      const sure = /\[c=([\d.]+)\]/.exec(texts.get(id)!)?.[1];
      const answer = a as { confidence?: number; probabilities?: Record<string, number>; choice?: string; noul?: number };
      if (question === 'stance' && sure) Object.assign(answer, { confidence: Number(sure), probabilities: { [answer.choice!]: Number(sure) } });
      const hateful = /\[h=([\d.]+)\]/.exec(texts.get(id)!)?.[1];
      if (question === 'hostile' && hateful) answer.noul = Number(hateful);
    }
    return answers;
  };
  const next = random(5);
  const pick = <T>(of: T[]) => of[Math.floor(next() * of.length)]!;
  const made = (size: number, accounts: number): SeedPost['thread'] => ({
    size,
    comments: Array.from({ length: size }, (_, i): CommentSpec => ({
      sender: pick(['person', 'person', 'person', 'person', 'person', 'bot', 'self', 'group', 'channel'] as const),
      // The first account writes much.
      who: next() < 0.3 ? 0 : Math.floor(next() * accounts),
      text: next() < 0.07 ? '' : `${pick(['[support]', '[oppose]', '[mixed]', ''])} ${next() < 0.3 ? '[hateful]' : ''} ${next() < 0.3 ? '[unsure]' : ''} ${next() < 0.4 ? '[yes]' : ''} ${pick(['[city]', '[port]', ''])} نظر ${i}`,
      reactions: next() < 0.3 ? [1 + Math.floor(next() * 5)] : [],
      replyTo: null,
    })),
  });
  const channel = (username: string, tgId: string, sizes: number[], from: number) => ({
    username,
    tgId,
    posts: sizes.map((size, i): SeedPost => ({ msgId: from + i, comments: size, thread: made(size, 12)! })),
  });
  const channels = [channel('harbour', '100', [120, 40, 8], 1), channel('lighthouse', '101', [90, 22], 20)];
  ({ selectionId } = await seedSelection(t.fake, channels));
  for (const c of channels) {
    for (const { msgId, thread } of c.posts) {
      const answers = thread!.comments!.flatMap((_, at): [number, number][] => (at > 0 && next() < 0.5 ? [[at, Math.floor(next() * at)]] : []));
      answerPlaces(t.fake, c.username, msgId, thread!.comments!, answers);
    }
  }
  const questions = [
    { kind: 'yesno', words: 'Is it a call to act?', options: [] },
    { kind: 'choice', words: 'Whom does it blame?', options: ['city', 'port'] },
  ];
  for (const way of WAYS) sets.set(way, await t.fetchComments(selectionId, { choose: way, perPost: 60, questions }));
}, 120_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

/** Every chosen comment of a set, read one by one, with its answers. */
function plainly(setId: string) {
  const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'), { readOnly: true });
  try {
    const rows = d
      .prepare(
        `SELECT c.post_id, c.msg_id, c.text, c.sender, c.commenter_id, c.reactions, p.channel_tg_id, c.context FROM comments c
         JOIN collection_posts p ON p.id = c.post_id WHERE c.set_id = ?`,
      )
      .all(setId) as Record<string, any>[];
    const context = rows.filter((r) => r.context === 1);
    const comments = rows
      .filter((r) => r.context === 0)
      .map((r) => {
        const answer = (question: string) => {
          const row = d
            .prepare('SELECT answer FROM comment_answers WHERE set_id = ? AND post_id = ? AND msg_id = ? AND question = ?')
            .get(setId, r.post_id, r.msg_id, question) as { answer: string | null } | undefined;
          return row?.answer ? JSON.parse(row.answer) : null;
        };
        const asked = r.sender === 'commenter' && r.text.trim() !== '';
        const said = asked ? answer('stance') : null;
        const noul = asked ? (answer('hostile')?.noul ?? null) : null;
        return {
          postId: Number(r.post_id),
          msgId: Number(r.msg_id),
          channel: String(r.channel_tg_id),
          commenter: r.sender === 'commenter' ? Number(r.commenter_id) : null,
          reactions: Number(r.reactions),
          text: String(r.text),
          stance: said === null ? null : said.confidence >= 0.6 ? (said.choice as string) : 'unsure',
          sure: said?.confidence as number | undefined,
          noul: noul as number | null,
        };
      });
    return { comments, context: context.length };
  } finally {
    d.close();
  }
}

const tally = (comments: ReturnType<typeof plainly>['comments']) => {
  const count = (test: (c: (typeof comments)[number]) => boolean) => comments.filter(test).length;
  return {
    judged: count((c) => c.stance !== null || c.noul !== null),
    support: count((c) => c.stance === 'support'),
    oppose: count((c) => c.stance === 'oppose'),
    mixed: count((c) => c.stance === 'mixed'),
    unrelated: count((c) => c.stance === 'unrelated'),
    unsure: count((c) => c.stance === 'unsure'),
    hostile: count((c) => c.noul !== null && c.noul >= 0.6),
    hostileOf: count((c) => c.noul !== null),
  };
};

const fewPlainly = (comments: ReturnType<typeof plainly>['comments']) => {
  const by = new Map<number, number>();
  for (const c of comments) if (c.commenter !== null) by.set(c.commenter, (by.get(c.commenter) ?? 0) + 1);
  const all = [...by.values()].sort((a, b) => b - a);
  const of = all.reduce((a, b) => a + b, 0);
  const top = all.slice(0, 3);
  const wrote = top.reduce((a, b) => a + b, 0);
  return of >= 20 && wrote * 3 > of ? { top, wrote, of } : null;
};

describe.each(WAYS)('the set chosen by %s', (way) => {
  const plain = () => plainly(sets.get(way)!.setId);

  // The newest comments are one page, so what they answer isn't kept.
  it('keeps answered comments that no number counts, where the way reads them', () => {
    expect(plain().context > 0).toBe(way !== 'newest');
  });

  it('gives each channel and the whole set the numbers of a plain count', () => {
    const { set } = sets.get(way)!;
    const { comments } = plain();
    expect(addReactions(set.posts.map((p) => p.reaction))).toMatchObject(tally(comments));
    const channels = channelsOf(set.posts);
    expect(channels.map((c) => c.channelId).sort()).toEqual(['100', '101']);
    for (const c of channels) {
      const its = comments.filter((x) => x.channel === c.channelId);
      expect(c.reaction, c.channelTitle).toMatchObject(tally(its));
      expect(c.posts).toBe(new Set(its.map((x) => x.postId)).size);
    }
  });

  it('gives the numbers of the user’s own questions, and filters and sorts by them, as a plain count does', () => {
    const { setId, set } = sets.get(way)!;
    const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'), { readOnly: true });
    const answers = d
      .prepare(
        `SELECT a.post_id, a.question, a.answer, p.channel_tg_id FROM comment_answers a
         JOIN comments c ON c.set_id = a.set_id AND c.post_id = a.post_id AND c.msg_id = a.msg_id AND c.context = 0
         JOIN collection_posts p ON p.id = a.post_id WHERE a.set_id = ? AND a.answer IS NOT NULL`,
      )
      .all(setId) as { post_id: number; question: string; answer: string; channel_tg_id: string }[];
    d.close();
    for (const q of set.questions) {
      const its = answers.filter((a) => a.question === q.id);
      expect(its.length).toBeGreaterThan(0);
      const value = (a: (typeof its)[number]) => {
        const said = JSON.parse(a.answer) as { noul?: number; option?: string };
        return said.noul === undefined ? said.option! : said.noul >= 0.5 ? 'yes' : 'no';
      };
      for (const c of channelsOf(set.posts)) {
        const own = c.own.find((o) => o.id === q.id)!;
        const mine = its.filter((a) => a.channel_tg_id === c.channelId);
        expect(own.answered).toBe(mine.length);
        for (const v of q.values) expect(own.counts[v.key], `${q.words} ${v.key}`).toBe(mine.filter((a) => value(a) === v.key).length);
      }
      for (const v of q.values) {
        const of = `q:${q.id}:${v.key}` as const;
        const perPost = set.posts.map((p) => {
          const mine = its.filter((a) => a.post_id === p.postId);
          return { id: p.postId, n: mine.length, share: mine.filter((a) => value(a) === v.key).length / mine.length };
        });
        const enough = perPost.filter((p) => p.n >= 20);
        const found = findPosts(set.posts, { ...NO_FIND, sort: of });
        expect(found.found.map((p) => p.postId)).toEqual([...enough].sort((a, b) => b.share - a.share).map((p) => p.id));
        expect(found.left).toHaveLength(set.posts.length - enough.length);
      }
    }
  });

  it('says how many the busiest accounts wrote, under each post and over the set', () => {
    const { set } = sets.get(way)!;
    const { comments } = plain();
    let posts = 0;
    for (const p of set.posts) {
      const expected = fewPlainly(comments.filter((c) => c.postId === p.postId));
      expect(p.fewAccounts, `post ${p.msgId}`).toEqual(expected);
      posts += expected ? 1 : 0;
    }
    expect(posts).toBeGreaterThan(0);
    const whole = fewPlainly(comments);
    expect(set.fewAccounts).toEqual(whole && { accounts: whole.top.length, wrote: whole.wrote, of: whole.of });
  });

  it('gives as examples the surest of each, never two of one account', async () => {
    const { setId, set } = sets.get(way)!;
    const { comments } = plain();
    for (const post of [null, set.posts[0]!.postId]) {
      const { body } = await t.json<CommentExamples>('GET', `/api/comments/${setId}/examples${post === null ? '' : `?post=${post}`}`);
      const among = comments.filter((c) => post === null || c.postId === post);
      const seen = new Set<number>();
      for (const group of ['support', 'oppose', 'mixed', 'hostile'] as const) {
        const sure = (c: (typeof among)[number]) => (group === 'hostile' ? c.noul! : c.sure!);
        const fits = (c: (typeof among)[number]) => (group === 'hostile' ? c.noul !== null && c.noul >= 0.6 : c.stance === group);
        const expected: string[] = [];
        for (const c of among.filter(fits).sort((a, b) => sure(b) - sure(a) || b.reactions - a.reactions || a.postId - b.postId || a.msgId - b.msgId)) {
          if (expected.length === 3) break;
          if (c.commenter === null || seen.has(c.commenter)) continue;
          seen.add(c.commenter);
          expected.push(`${c.postId}/${c.msgId}`);
        }
        const got = body.examples[group].map((e) => `${e.postId}/${/comment=(\d+)$/.exec(e.url)![1]}`);
        expect(got, `${group} of ${post ?? 'the set'}`).toEqual(expected);
      }
      expect(Object.keys(body.examples.support[0] ?? { postId: 0, url: '', date: 0, text: '' }).sort()).toEqual(['date', 'postId', 'text', 'url']);
    }
  });
});

describe('the rule of the examples', () => {
  it('takes the surest, then the most reactions, and none that is unsure or not a commenter’s', async () => {
    const comments: CommentSpec[] = [
      by(1, '[support] [c=0.7] a', 9),
      by(2, '[support] [c=0.95] b'),
      by(3, '[support] [c=0.8] c', 1),
      by(4, '[support] [c=0.8] d', 5),
      by(2, '[support] [c=0.99] the same account again'),
      by(5, '[support] [c=0.3] not sure at all', 50),
      { sender: 'self', text: '[support] [c=1] the channel', replyTo: null },
      { sender: 'group', text: '[support] [c=1] an admin', replyTo: null },
      { sender: 'bot', who: 1, text: '[support] [c=1] a bot', replyTo: null },
      by(6, '[oppose] [h=0.95] [c=0.9] e'),
      by(7, '[hateful] [h=0.7] f', 3),
      by(8, '[mixed] [c=0.9] same words', 2),
      by(9, '[mixed] [c=0.9]  Same words'),
      by(10, '[mixed] [c=0.8] other words'),
    ];
    const { selectionId: id } = await seedSelection(t.fake, [{ username: 'quayside', tgId: '102', posts: [{ msgId: 1, comments: comments.length, thread: { size: comments.length, comments } }] }], 'Quay');
    const { setId } = await t.fetchComments(id);
    const { body } = await t.json<CommentExamples>('GET', `/api/comments/${setId}/examples`);
    const texts = (group: keyof CommentExamples['examples']) => body.examples[group].map((e) => e.text.replace(/\[[^\]]*\]\s*/g, ''));
    expect(texts('support')).toEqual(['the same account again', 'd', 'c']);
    expect(texts('oppose')).toEqual(['e']);
    expect(texts('hostile')).toEqual(['f']);
    // Never the same words twice, whoever wrote them.
    expect(texts('mixed')).toEqual(['same words', 'other words']);
  });

  it('takes no comment without a letter or a digit, also where a side has no other', async () => {
    // Emoji and signs alone are judged, and say too little to stand as an example.
    const texts = ['👍👍', '+', '+1', 'بله', '۱۰۰', '🤬', '!!!', '1️⃣', 'ℹ️'];
    const sides = [...Array(5).fill('support'), ...Array(4).fill('oppose')];
    gateway.answer = () =>
      Object.fromEntries(sides.flatMap((choice, i) => [[`stance_c${i}`, { type: 'choice', choice, confidence: 0.99 }], [`hostile_c${i}`, { type: 'noul', noul: choice === 'oppose' ? 0.99 : 0 }]]));
    const comments = texts.map((text, i) => by(i + 1, text));
    const { selectionId: id } = await seedSelection(t.fake, [{ username: 'slipway', tgId: '103', posts: [{ msgId: 1, comments: texts.length, thread: { size: texts.length, comments } }] }], 'Slipway');
    const { setId, set } = await t.fetchComments(id);
    gateway.answer = null;
    expect(set.posts[0]!.reaction).toMatchObject({ judged: 9, support: 5, oppose: 4, hostile: 4 });
    const { body } = await t.json<CommentExamples>('GET', `/api/comments/${setId}/examples`);
    expect(body.examples.support.map((e) => e.text).sort()).toEqual(['+1', 'بله', '۱۰۰']);
    expect([body.examples.oppose, body.examples.hostile]).toEqual([[], []]);
  });

  it('answers 404 for a set or a post that isn’t there', async () => {
    const { setId } = sets.get('newest')!;
    expect((await t.json('GET', '/api/comments/cms_none/examples')).status).toBe(404);
    expect((await t.json('GET', `/api/comments/${setId}/examples?post=999999`)).status).toBe(404);
  });
});

describe('the posts of a selection whose comments were read', () => {
  it('are each given with their newest set', async () => {
    const { body } = await t.json<{ posts: { postId: number; setId: string; channelId: string; msgId: number }[] }>('GET', `/api/selections/${selectionId}/comments/read`);
    const { set } = sets.get('most')!;
    expect(body.posts.map((p) => p.postId).sort()).toEqual(set.posts.filter((p) => p.read > 0).map((p) => p.postId).sort());
    expect(new Set(body.posts.map((p) => p.setId))).toEqual(new Set([set.id]));
    for (const p of body.posts) expect(set.posts.find((x) => x.postId === p.postId)).toMatchObject({ channelId: p.channelId, msgId: p.msgId });
  });
});

/** No route takes a commenter's number or gives one commenter's comments under more than one post. */
describe('a commenter’s number', () => {
  const NAMES = ['commenter', 'commenterId', 'commenter_id', 'number', 'who', 'author', 'account', 'sender', 'by', 'user', 'q', 'search', 'sort', 'show', 'filter'];

  it('as a parameter of any route changes nothing', { timeout: 60_000 }, async () => {
    const { routesOf } = await import('../../src/server/http/app.js');
    // Every route that reads; a run's events are a stream without an end, and hold no comments.
    const routes = [...new Set(routesOf.get(t.app)!.filter((r) => r.method === 'GET' && !r.url.endsWith('/events')).map((r) => r.url))];
    const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'), { readOnly: true });
    const ids = (table: string) => d.prepare(`SELECT id FROM ${table}`).all().map((r) => String(r.id));
    const { number } = d.prepare('SELECT number FROM commenters ORDER BY id LIMIT 1').get() as { number: number };
    let compared = 0;
    for (const route of routes) {
      for (const url of urlsOf(route, ids)) {
        const plain = await t.app.inject({ method: 'GET', url });
        if (plain.statusCode !== 200) continue;
        // The lists of posts have a search in the posts' text, which is no parameter about comments.
        for (const name of NAMES.filter((n) => !(n === 'q' && url.endsWith('/posts') && !url.includes('/comments')))) {
          for (const value of [String(number), `Commenter ${number}`]) {
            const asked = await t.app.inject({ method: 'GET', url: `${url}${url.includes('?') ? '&' : '?'}${name}=${encodeURIComponent(value)}` });
            // Refused, or as if it hadn't been said.
            if (asked.statusCode === 200) expect(asked.body, `${url} with ${name}`).toBe(plain.body);
            compared++;
          }
        }
      }
    }
    d.close();
    expect(compared).toBeGreaterThan(200);
  });
});
