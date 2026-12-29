import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { reliabilityOf } from '../../src/server/comments/reliability.js';
import measurement from '../../src/shared/commentMeasurement.json' with { type: 'json' };
import type { CommentSetView } from '../../src/shared/comments.js';
import { commentsApp } from '../helpers/commentsApp.js';
import { seedSelection } from '../helpers/commentedSelection.js';
import type { CommentSpec } from '../helpers/fake-comments-telegram.js';
import { fakeGateway, KEY } from '../helpers/fakeGateway.js';
import { parseCsv, unmarked } from '../helpers/parseCsv.js';
import { unzip } from '../helpers/unzip.js';
import { appOf } from '../helpers/appOf.js';

/** What the export of a comment set (#126) says of sets that are cut short, not judged, or only partly. */

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
const CHANNEL = 'ساحل ‮بندر';
const TEXTS = ['[support] да', '[oppose] این درست نیست', '[mixed] ok', 'fine [hateful]', '[oppose] [unsure] hm', '[oppose] no'];
let selectionId: string;

const thread = (size: number, sender: CommentSpec['sender'] = 'person') => ({
  size,
  comments: Array.from({ length: size }, (_, i): CommentSpec => ({ sender, who: i % 7, replyTo: null, text: TEXTS[i % 6]! })),
});

beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    const { registerCommentExport } = await import('../../src/server/export/commentRoutes.js');
    return appOf(registerRuns, registerComments, registerCommentExport);
  }, { comments: { perPost: 1000 }, llm: { maxConcurrency: 1 } });
  gateway.install();
  const { comments } = thread(40);
  const withOthers = comments.map((c, i) => (i % 10 === 3 ? { ...c, sender: 'self' as const } : c));
  ({ selectionId } = await seedSelection(t.fake, [
    {
      username: 'gulls',
      tgId: '3010',
      title: CHANNEL,
      posts: [
        ...[19, 20, 21].map((size, i) => ({ msgId: i + 1, comments: size, thread: thread(size) })),
        { msgId: 4, comments: 30, thread: thread(30), text: '' },
        { msgId: 5, comments: 'none' },
        { msgId: 6 },
        { msgId: 7, comments: 40, thread: { size: 40, comments: withOthers } },
        { msgId: 8, comments: 300, thread: thread(300) },
      ],
    },
    { username: 'terns', tgId: '3011', posts: [{ msgId: 1, comments: 25, thread: { size: 25, error: 'CHANNEL_PRIVATE' } }, { msgId: 2, comments: 30, thread: thread(30) }] },
  ]));
}, 60_000);
afterAll(async () => {
  process.env.OPENROUTER_API_KEY = KEY;
  vi.unstubAllGlobals();
  await t.close();
});

async function exported(setId: string) {
  const files = unzip((await t.app.inject({ method: 'GET', url: `/api/comments/${setId}/export` })).rawPayload);
  const [head, ...rows] = parseCsv(files['posts.csv']!);
  return {
    raw: files['method.md']!,
    note: files['method.md']!.replace(/\\(?=.)/g, '').replace(/[⁦-⁩]/g, '').replace(/\*\*/g, ''),
    posts: rows.map((r) => Object.fromEntries(r.map((cell, i) => [unmarked(head![i]!), unmarked(cell)]))),
  };
}
const fetched = async (body: object) => {
  const { setId, set } = await t.fetchComments(selectionId, body);
  return { ...(await exported(setId)), set };
};
const start = async (body: object) => (await t.json('POST', `/api/selections/${selectionId}/comments`, body)).body as { runId: string; commentSetId: string };
const cancel = (runId: string) => t.json('POST', `/api/runs/${runId}/cancel`);
const SIDES = ['support', 'oppose', 'mixed', 'no side', 'unsure'];

describe('a judged set', () => {
  let set: Awaited<ReturnType<typeof fetched>>;
  beforeAll(async () => {
    set = await fetched({ perPost: 1000 });
  });
  const ofPost = (msgId: number) => set.posts.find((p) => p.link!.endsWith(`gulls/${msgId}`))!;

  it('gives a share from 20 judged comments on and the count alone under it', () => {
    for (const [msgId, judged] of [[1, 19], [2, 20], [3, 21]] as const) {
      const row = ofPost(msgId);
      expect([row['judged for their stance'], row['judged for hostility']]).toEqual([String(judged), String(judged)]);
      for (const side of [...SIDES, 'hostile']) {
        expect(row[side], side).toMatch(/^\d+$/);
        expect(row[`${side} (%)`] !== '', `${side} (%) of ${judged}`).toBe(judged >= 20);
      }
    }
    expect(set.note).toContain('there is none under 20 of them');
  });

  it('gives no side to comments under a post without text, and says what the shares rest on', () => {
    const row = ofPost(4);
    expect([row['comments judged'], row['judged for their stance'], row['judged for hostility']]).toEqual(['30', '0', '30']);
    for (const side of SIDES) expect([row[side], row[`${side} (%)`]]).toEqual(['', '']);
    expect(row['hostile (%)']).not.toBe('');
    const judged = (set.set as CommentSetView).posts.reduce((n, p) => n + p.reaction.judged, 0);
    expect(set.note).toContain(`From ${judged} judged comments under 7 posts: support`);
    expect(set.note).toMatch(new RegExp(`unsure \\d+ \\(\\d+ %\\), of ${judged - 30}; hostile \\d+ \\(\\d+ %\\)\\.`));
  });

  it('keeps the numbers after a channel’s name in their order, whatever its direction', () => {
    expect(set.raw).toMatch(/Channel ⁨[^\n]*⁩: ⁦From [^\n]*⁩\n/);
  });

  it('leaves no answer out in silence: nothing lacks one, and nothing is said of it', () => {
    expect(set.note).not.toMatch(/lacks? at least one answer/);
  });
});

it('calls a share of 0 beside a count “under 1 %”', async () => {
  const { setId } = await t.fetchComments(selectionId, { perPost: 1000 });
  const db = (await import('../../src/server/db.js')).getDb();
  const all = "set_id = ? AND question = 'stance' AND answer IS NOT NULL";
  const say = (choice: string, more = '') =>
    db.prepare(`UPDATE comment_answers SET answer = json_set(answer, '$.choice', ?, '$.confidence', 1) WHERE ${all}${more}`).run(choice, setId).changes;
  expect(say('support')).toBeGreaterThan(200);
  expect(say('oppose', ' AND msg_id = (SELECT max(msg_id) FROM comment_answers WHERE question = \'stance\')')).toBe(1);
  const { note } = await exported(setId);
  expect(note).toContain('oppose 1 (under 1 %), mixed 0 (0 %)');
});

describe('what is missing and why', () => {
  it('tells the limit for the whole fetch once', async () => {
    const { note, posts } = await fetched({ choose: 'newest', perPost: 35, total: 120 });
    expect(note).toMatch(/The limit for the whole fetch was reached: \d posts were left out and 1 post was read only partly\./);
    expect(note).not.toMatch(/Left out:|Only partly read:/);
    expect(posts.some((p) => p['why comments are missing'] === 'Left out')).toBe(true);
  });

  it('blames no limit for the comments that a ranking leaves out', async () => {
    const { note } = await fetched({ choose: 'most', perPost: 45 });
    expect(note).toContain('1 post has more comments than were read, because of the limit per post or the share.');
    expect(note).toContain('1 post has fewer comments here than Telegram counted, although no limit was reached: comments by the channel itself');
    expect(note).not.toContain('The limit for the whole fetch');
  });

  it('says that the fetch failed, and which posts it didn’t reach', async () => {
    t.fake.failRequest(t.fake.requests().length + 6, 'CONNECTION');
    const { note, set } = await fetched({ choose: 'most', perPost: 35 });
    expect(set.status).toBe('incomplete');
    expect(note).toContain('The fetch didn’t finish. Telegram gave no answer');
    expect(note).toMatch(/Not reached: \d posts/);
  });

  it('says that the fetch was still running, and that it was cancelled', async () => {
    let live: Awaited<ReturnType<typeof start>> | undefined;
    let requests = 0;
    let during = '';
    t.fake.beforeRequest(async () => {
      if (!live || ++requests !== 3) return;
      during = (await exported(live.commentSetId)).note;
      await cancel(live.runId);
    });
    live = await start({ choose: 'spread', perPost: 35 });
    await t.ended(live.runId);
    expect(during).toContain('The comments were still being fetched when this was made.');
    expect(during).toMatch(/Not reached: \d posts/);
    const { note } = await exported(live.commentSetId);
    expect(note).toContain('The fetch was cancelled: what was read is here.');
    expect(note).not.toContain('still being fetched');
  });
});

describe('answers that are missing', () => {
  it('says how many comments lack one when the judging was cancelled', async () => {
    let live: Awaited<ReturnType<typeof start>> | undefined;
    let requests = 0;
    gateway.before = async () => {
      if (live && ++requests === 3) await cancel(live.runId);
    };
    live = await start({ choose: 'newest', perPost: 35, questions: [{ kind: 'yesno', words: 'calls for violence', options: [] }] });
    await t.ended(live.runId);
    gateway.before = null;
    const { note, posts } = await exported(live.commentSetId);
    const { set } = (await t.json('GET', `/api/comments/${live.commentSetId}`)).body as { set: CommentSetView };
    const lacking = set.posts.reduce((n, p) => n + p.waiting, 0);
    expect(note).toContain(`${lacking} comments lack at least one answer. The judging was cancelled.`);
    const untouched = posts.find((p) => p['not asked yet'] !== '0' && p['comments judged'] === '0')!;
    expect([untouched.support, untouched.hostile, untouched['question 1 “⁨calls for violence⁩” = “⁨yes⁩”']]).toEqual(['', '', '']);
  });

  it('gives a set that was never judged no numbers and no rules for them', async () => {
    delete process.env.OPENROUTER_API_KEY;
    const { note } = await fetched({ choose: 'spread', perPost: 35 });
    process.env.OPENROUTER_API_KEY = KEY;
    expect(note).toContain('Jev, the model that judges comments, has judged none of this set.');
    expect(note).not.toMatch(/All posts together|confidence|A share is/);
  });
});

it('calls the judgement tried only where every answer came from the measured model and wording', () => {
  const measured = { model: measurement.jevModel, wording: measurement.wording };
  const NOT = 'How well Jev judges comments in Russian has not been measured.';
  expect(reliabilityOf(['ru'], [measured])).toMatch(/^Jev was only tried on a small sample/);
  expect(reliabilityOf(['ru'], [measured, { ...measured, wording: measured.wording + 1 }])).toBe(NOT);
  expect(reliabilityOf(['ru'], [{ ...measured, model: 'another/jev' }, measured])).toBe(NOT);
});
