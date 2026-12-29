import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addReactions, reactionParts, shares } from '../../src/shared/commentNumbers.js';
import { CommentSetPage } from '../../src/client/pages/Comments.js';
import { channelsOf, NO_FIND } from '../../src/shared/commentFind.js';
import type { CommentSetView } from '../../src/shared/comments.js';
import { commentsApp } from '../helpers/commentsApp.js';
import { answerPlaces, seedSelection, type SeedPost } from '../helpers/commentedSelection.js';
import { fakeGateway } from '../helpers/fakeGateway.js';
import { parseCsv, unmarked } from '../helpers/parseCsv.js';
import { unzip } from '../helpers/unzip.js';
import { appOf } from '../helpers/appOf.js';

/**
 * The export of a comment set (#126): its CSVs against what the page shows and what is stored, for
 * made-up sets of every way of choosing.
 */

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
const WAYS = ['every comment', 'spread', 'newest', 'most'] as const;
type Way = (typeof WAYS)[number];
const sets = new Map<Way, { setId: string; set: CommentSetView; files: Record<string, string> }>();

const OWN = [
  { kind: 'yesno', words: 'calls for violence', options: [] },
  { kind: 'choice', words: 'کدام واژه؟', options: ['ok', 'no answer'] },
];
const NASTY = ['=HYPERLINK("http://x","y")', '+1\n-2', '@name; =3', 'متن فارسی ۱۲۳', 'two\r\nlines, "quoted"'];

function random(seed: number) {
  return () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
}

beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    const { registerCommentExport } = await import('../../src/server/export/commentRoutes.js');
    return appOf(registerRuns, registerComments, registerCommentExport);
  }, { comments: { perPost: 1000 } });
  gateway.install();
  const next = random(11);
  const pick = <T>(of: T[]) => of[Math.floor(next() * of.length)]!;
  const posts: SeedPost[] = [0, 1, 4, 19, 20, 21, 41, 90, 130].map((size, i) => {
    const comments = Array.from({ length: size }, () => ({
      sender: pick(['person', 'person', 'person', 'person', 'person', 'self', 'group', 'bot', 'channel', 'deleted'] as const),
      text:
        next() < 0.08
          ? ''
          : next() < 0.08
            ? pick(NASTY)
            : `${next() < 0.3 ? '[yes]' : ''} ${pick(['', '[ok]'])} ${pick(['', '[support]', '[oppose]', '[mixed]'])} ${next() < 0.25 ? '[hateful]' : ''} ${next() < 0.15 ? '[unsure]' : ''} ${pick(['ok', 'слово', 'سلام'])}`,
      replyTo: null,
    }));
    return { msgId: i + 1, comments: size, text: i === 6 ? '' : i === 7 ? '=1+1 متن' : `Post ${i + 1}`, thread: { size, comments: comments as never } };
  });
  const { selectionId } = await seedSelection(t.fake, [
    { username: 'harbour', tgId: '100', posts },
    { username: 'lighthouse', tgId: '101', posts: [{ msgId: 1, comments: 25, thread: { size: 25 } }, { msgId: 2, comments: 5, thread: { size: 5, error: 'MSG_ID_INVALID' } }] },
  ]);
  for (const { msgId, thread } of posts) {
    const answers = (thread!.comments ?? []).flatMap((_, at): [number, number][] => (at > 0 && next() < 0.6 ? [[at, Math.floor(next() * at)]] : []));
    answerPlaces(t.fake, 'harbour', msgId, thread!.comments!, answers);
  }
  gateway.fail = (n) => (n % 7 === 3 ? 400 : null);
  for (const way of WAYS) {
    const { setId, set } = await t.fetchComments(selectionId, { questions: OWN, ...(way === 'every comment' ? {} : { choose: way, perPost: 45 }) });
    const res = await t.app.inject({ method: 'GET', url: `/api/comments/${setId}/export` });
    expect(res.statusCode).toBe(200);
    sets.set(way, { setId, set, files: unzip(res.rawPayload) });
  }
}, 120_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

/** The rows of a CSV by the names of its columns, each cell without the app's marks. */
function rowsOf(csv: string): Record<string, string>[] {
  const [head, ...rows] = parseCsv(csv);
  const names = head!.map(unmarked);
  expect(new Set(names).size, 'every column has a name of its own').toBe(names.length);
  return rows.map((r) => Object.fromEntries(r.map((cell, i) => [names[i]!, unmarked(cell)])));
}

const str = (n: number | null) => (n === null ? '' : String(n));

describe.each(WAYS)('the export of a comment set, with %s', (way) => {
  it('has the page’s numbers for every post of the set', () => {
    const { set, files } = sets.get(way)!;
    const rows = rowsOf(files['posts.csv']!);
    expect(rows.map((r) => r.link)).toEqual(set.posts.map((p) => p.url));
    set.posts.forEach((post, i) => {
      const row = rows[i]!;
      const r = post.reaction;
      expect(row.channel).toBe(post.channelTitle);
      expect(row['beginning of its text']).toBe(post.excerpt);
      expect([row['comments there are'], row['comments read'], row['comments judged']]).toEqual([str(post.total), str(post.read), str(r.judged)]);
      const stanceJudged = r.support + r.oppose + r.mixed + r.unrelated + r.unsure;
      const parts = new Map(reactionParts(r).map((p) => [p.key, p]));
      for (const [key, column] of [['support', 'support'], ['oppose', 'oppose'], ['mixed', 'mixed'], ['unrelated', 'no side'], ['unsure', 'unsure'], ['hostile', 'hostile']] as const) {
        const of = key === 'hostile' ? r.hostileOf : stanceJudged;
        expect(row[column], `${column} of ${post.msgId}`).toBe(of === 0 ? '' : String(r[key]));
        const shown = of < 20 ? '' : String(parts.get(key)?.percent ?? 0);
        expect(row[`${column} (%)`], `${column} (%) of ${post.msgId}`).toBe(shown);
      }
      for (const [n, q] of set.questions.entries()) {
        const tally = post.own.find((o) => o.id === q.id)!;
        const name = `question ${n + 1} “⁨${q.words}⁩”`;
        expect(row[`${name}, answered`]).toBe(str(tally.answered));
        // Where nothing was answered there is nothing to count: empty, as with the sides.
        const share = tally.answered < 20 ? null : shares(q.values.map((v) => tally.counts[v.key]!));
        q.values.forEach((value, at) => {
          const column = `${name} = “⁨${value.words}⁩”`;
          expect(row[column]).toBe(tally.answered === 0 ? '' : str(tally.counts[value.key]!));
          expect(row[`${column} (%)`]).toBe(share ? String(share[at]) : '');
        });
        expect(row[`${name}, no answer`]).toBe(str(tally.without));
      }
      expect([row['judged for their stance'], row['judged for hostility']]).toEqual([str(stanceJudged), str(r.hostileOf)]);
      expect([row['without an answer'], row['not asked yet']]).toEqual([str(r.without), str(r.open)]);
      const few = post.fewAccounts;
      expect([row['accounts that wrote most'], row['comments they wrote'], row['of comments by commenters']]).toEqual(
        few ? [String(few.top.length), String(few.wrote), String(few.of)] : ['', '', ''],
      );
    });
  });
});

const SIDE: Record<string, string> = { support: 'support', oppose: 'oppose', mixed: 'mixed', unrelated: 'no side', unsure: 'unsure' };
const WRITTEN_BY: Record<string, string> = { commenter: 'a commenter', channel: 'the channel', admin: 'an admin', bot: 'a bot' };
/** A text as a file holds it: without the control characters that no program reads. */
const printable = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '\ufffd');

/** The chosen comments of a set as they are stored, post by post in the set's order, the oldest first. */
function stored(setId: string) {
  const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'), { readOnly: true });
  try {
    const settings = JSON.parse(String(d.prepare('SELECT settings FROM comment_sets WHERE id = ?').get(setId)!.settings));
    const rows = d
      .prepare(
        `SELECT c.*, p.text AS post_text, ch.username, p.msg_id AS post_msg FROM comments c
         JOIN comment_posts cp ON cp.set_id = c.set_id AND cp.post_id = c.post_id
         JOIN collection_posts p ON p.id = c.post_id
         JOIN collection_channels ch ON ch.collection_id = p.collection_id AND ch.tg_id = p.channel_tg_id
         WHERE c.set_id = ? AND c.context = 0 ORDER BY cp.position, c.msg_id`,
      )
      .all(setId);
    const answers = d.prepare('SELECT question, answer FROM comment_answers WHERE set_id = ? AND post_id = ? AND msg_id = ?');
    return {
      settings,
      rows: rows.map((r) => ({
        ...r,
        answers: new Map(answers.all(setId, r.post_id!, r.msg_id!).map((a) => [String(a.question), a.answer === null ? null : JSON.parse(String(a.answer))])),
      })) as any[],
    };
  } finally {
    d.close();
  }
}

describe.each(WAYS)('the comments of a set, with %s', (way) => {
  it('are the stored chosen ones, with what Jev said of each', () => {
    const { setId, set, files } = sets.get(way)!;
    const { rows, settings } = stored(setId);
    const found = rowsOf(files['comments.csv']!);
    expect(found).toHaveLength(rows.length);
    expect(rows.length).toBe(set.comments);
    const numbers = new Map<number, Map<number, number>>();
    rows.forEach((c, i) => {
      const row = found[i]!;
      const link = `https://t.me/${c.username}/${c.post_msg}`;
      const commenter = c.sender === 'commenter';
      // A number within its post, in the order of appearance.
      const under = numbers.get(c.post_id) ?? numbers.set(c.post_id, new Map()).get(c.post_id)!;
      if (commenter && !under.has(c.commenter_id)) under.set(c.commenter_id, under.size + 1);
      const asked = commenter && c.text.trim() !== '';
      const postHasText = c.post_text.trim() !== '';
      const said = (question: string, applies: boolean, words: (a: any) => string | number) => {
        if (!applies) return 'not asked';
        const a = c.answers.get(question);
        return a === undefined ? 'not asked yet' : a === null ? 'no answer' : String(words(a));
      };
      const stance = c.answers.get('stance');
      const sure = stance && (stance.confidence ?? stance.probabilities?.[stance.choice] ?? null);
      const hostile = c.answers.get('hostile');
      expect(row, `comment ${c.msg_id} of post ${c.post_msg}`).toMatchObject({
        post: link,
        link: `${link}?comment=${c.msg_id}`,
        'date (UTC)': new Date(c.date * 1000).toISOString().replace('.000Z', 'Z'),
        text: printable(c.text),
        'answers a comment': c.reply_to === null ? 'no' : 'yes',
        'written by': WRITTEN_BY[c.sender],
        'commenter (numbered within this post)': commenter ? String(under.get(c.commenter_id)) : '',
        'stance, as Jev gave it': said('stance', asked && postHasText, (a) => SIDE[a.choice]!),
        'confidence of the stance': asked && postHasText && sure != null ? String(sure) : '',
        'counted as': said('stance', asked && postHasText, (a) => (sure >= settings.sureFrom ? SIDE[a.choice]! : 'unsure')),
        'probability of hostile': said('hostile', asked, (a) => a.noul),
        'counted as hostile': asked && hostile ? (hostile.noul >= settings.hostileFrom ? 'yes' : 'no') : '',
      });
      set.questions.forEach((q, n) => {
        const name = `question ${n + 1} “\u2068${q.words}\u2069”`;
        expect(row[name]).toBe(
          said(q.id, asked, (a) =>
            q.kind === 'yesno' ? (a.noul >= settings.yesFrom ? 'yes' : 'no') : q.values.find((v) => v.key === a.option)!.words,
          ),
        );
      });
    });
    expect([...numbers.values()].some((under) => under.size > 1), 'several commenters under a post').toBe(true);
  });
});

it('lets no cell of either CSV be read as a formula, and keeps the words', () => {
  for (const way of WAYS) {
    const { files } = sets.get(way)!;
    for (const name of ['posts.csv', 'comments.csv']) {
      for (const cell of parseCsv(files[name]!).flat()) expect(cell, `${name}, ${way}`).not.toMatch(/^[\s]*[=+\-@\t\r\n]|[;\t][ ]*[=+\-@]/);
    }
  }
  const texts = rowsOf(sets.get('every comment')!.files['comments.csv']!).map((r) => r.text);
  for (const text of NASTY) expect(texts).toContain(text);
});

it('numbers nobody across posts, and calls nobody by the collection’s number', () => {
  const { files } = sets.get('every comment')!;
  for (const [name, text] of Object.entries(files)) expect(text, name).not.toMatch(/Commenter \d/);
});

it('says why a post has no comments', () => {
  const rows = rowsOf(sets.get('every comment')!.files['posts.csv']!);
  const reasons = rows.map((r) => r['why comments are missing']);
  expect(reasons).toContain('No comments');
  expect(reasons).toContain('Closed or deleted since the walk');
});

describe.each(WAYS)('the method note, with %s', (way) => {
  const note = () => sets.get(way)!.files['method.md']!;
  /** Without the marks of Markdown and of direction. */
  const plain = () => note().replace(/\\(?=.)/g, '').replace(/[\u2066-\u2069]/g, '').replace(/\*\*/g, '');

  it('says how the comments were chosen and how many there were', () => {
    const { set } = sets.get(way)!;
    const text = plain();
    const chosen = { 'every comment': 'spread evenly', spread: 'spread evenly', newest: 'The newest comments', most: 'The most reactions or replies' }[way];
    expect(text).toContain(chosen);
    expect(text).toContain(`Comments read: ${set.comments}`);
    expect(text).toContain(`Comments these posts have: ${set.existOpen ? 'at least ' : ''}${set.exist.toLocaleString('en-US')}`);
    expect(text.includes('oldest 1,000')).toBe(way === 'most');
    expect(text.includes('newest to the oldest')).toBe(false);
    expect(text).toContain('No comments: 1 post');
    expect(text).toContain('Closed or deleted since the walk: 1 post');
    expect(text).toContain('or without that one where it wasn’t read');
    expect(text.match(/limit/g)?.length ?? 0, 'the limits are told once').toBeLessThanOrEqual(2);
  });

  it('says how they were judged and what the numbers can’t say', () => {
    const { set } = sets.get(way)!;
    const text = plain();
    expect(text).toContain('A share is a hint and not a result');
    expect(text).toContain('a confidence under 60 %');
    expect(text).toContain('at least 50 %');
    expect(text).toContain('typesafe/jev');
    expect(text).toContain('How well Jev answers your own questions hasn’t been measured.');
    expect(text).toContain('not of one argument');
    expect(text).toContain('the commenters under these posts');
    expect(text).toContain('the numbers start again under each post');
    expect(text).toContain('add nobody up over posts');
    expect(text).toContain('An empty cell in posts.csv is a number that can’t be given');
    expect(text).toContain('the whole set');
    expect(text).toContain(set.questions[0]!.words);
  });

  it('gives all posts together and each channel as the page does', () => {
    const { set } = sets.get(way)!;
    const whole = addReactions(set.posts.map((p) => p.reaction));
    const together = (r: typeof whole) => {
      const parts = new Map(reactionParts(r).map((p) => [p.key, p]));
      return (['support', 'oppose', 'mixed', 'unrelated', 'unsure'] as const).map(
        (key) => `${SIDE[key]} ${r[key]}${shares([r.support, r.oppose, r.mixed, r.unrelated, r.unsure]) ? ` (${parts.get(key)?.percent ?? 0} %)` : ''}`,
      ).join(', ');
    };
    expect(plain()).toContain(together(whole));
    const channels = channelsOf(set.posts).filter((c) => c.posts > 0);
    expect(channels.length).toBe(2);
    for (const c of channels) expect(plain()).toContain(together(c.reaction));
  });

  it('has the same words as a page', () => {
    expect(sets.get(way)!.files['method.html']).toContain('the commenters under these posts');
  });
});

it('is offered on the set’s page, also while it is filtered', () => {
  const { setId, set } = sets.get('every comment')!;
  for (const find of [NO_FIND, { ...NO_FIND, least: 20 }]) {
    const page = renderToStaticMarkup(createElement(CommentSetPage, { set, find }));
    expect(page).toContain(`href="/api/comments/${setId}/export"`);
    expect(page).toContain('Export the whole set (ZIP)');
  }
});

it('knows no set that isn’t there', async () => {
  const res = await t.app.inject({ method: 'GET', url: '/api/comments/cms_nothing/export' });
  expect(res.statusCode).toBe(404);
});
