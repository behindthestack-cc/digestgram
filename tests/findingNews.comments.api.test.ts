import { expect, it, vi } from 'vitest';
import { asks, call, llm, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, ended, goOn, QUESTION, walk } from './helpers/refreshWorld.js';
import { markWords, type NewsView } from '../src/shared/findingNews.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerFindingNews } = await import('../src/server/findingNews/routes.js');
  const { registerComments } = await import('../src/server/comments/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerFindingNews, registerComments, registerRefresh);
});

/** What is new in the findings of comments (#164): two sets, of which each has a comment of its own. */

const read = { round: 0 };
vi.mock('../src/server/comments/mtproto.js', () => ({
  mtprotoComments: () => ({
    findChannel: async (username: string) => ({ tgId: username === 'alpha' ? '11' : '12' }),
    readBlock: async (_channel: unknown, postId: number, { limit }: { limit: number }) => {
      const of = (n: number, text: string) => ({ msgId: 900 + n, date: 1_790_000_000 + n, text: `${text}, says an admin under post ${postId}.`, reactions: 0, replyTo: null, place: n + 1, sender: { kind: 'admin' as const } });
      const comments = [of(0, 'The quay stays open'), of(1, `We were ${read.round ? 40 : 12} boats there`), of(2 + read.round, 'Nobody asked the fishers')];
      return { count: 3, comments: limit ? comments : [], offsetRank: 0, length: 3, lastId: 900, older: false };
    },
  }),
}));

it('compares comments by their number under the post, and shows both versions of an edited one', async () => {
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (o) => {
    if (o.model !== 'test/reader' || o.system?.startsWith('You are the filtering editor')) return chat(o);
    const { posts } = JSON.parse(o.user) as { posts: { post: number; comments?: { comment: number; text: string }[] }[] };
    const findings = posts.flatMap((p) => (p.comments ?? []).map((c) => ({ post: p.post, comment: c.comment, quote: c.text, translation: 'T', values: {} })));
    return { model: o.model, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.001 }, text: JSON.stringify({ findings }) };
  });
  const first = await walk();
  const fetched = await call<{ runId: string; commentSetId: string }>('POST', `/api/selections/${first.selectionId}/comments`, {});
  await ended(fetched.body.runId);
  const before = await ask(first.selectionId, { ...QUESTION, comments: { set: fetched.body.commentSetId } });
  read.round = 1;
  let view = await refresh(first.collectionId, { comments: [first.selectionId] });
  // It asks before a step that costs more than was shown.
  for (let i = 0; i < 4 && view.state !== 'done'; i++) view = await goOn(view);
  expect(view.state, JSON.stringify(view.steps)).toBe('done');
  const second = madeOf(view, 'analysis');

  const { news } = (await call<{ news: NewsView }>('GET', `/api/analyses/${second}/news`)).body;
  expect(news.counts.map((c) => [c.group, c.now, c.before])).toEqual([['known', 8, 8], ['new_edited', 8, 0], ['gone_edited', 0, 8], ['cant_comment', 8, 8]]);
  expect(news.numbers!.map((n) => [n.origin, n.commentFindings])).toEqual([['before', 24], ['now', 24]]);
  const [number, mark] = Object.entries(news.marks).find(([, m]) => m.group === 'new_edited')!;
  expect(markWords(mark)).toBe('new, from an edited comment');
  const { status, body } = await call<Record<string, string>>('GET', `/api/analyses/${second}/news/versions?since=${before}&finding=${number}`);
  expect(status).toBe(200);
  // The two texts and nothing of who wrote them.
  expect(Object.keys(body)).toEqual(['before', 'now']);
  expect(body.before).toMatch(/^We were 12 boats there, says an admin under post \d\.$/);
  expect(body.now).toBe(body.before!.replace('12', '40'));
  const only = Object.entries(news.marks).find(([, m]) => m.group === 'cant_comment')![0];
  expect((await call('GET', `/api/analyses/${second}/news/versions?since=${before}&finding=${only}`)).status).toBe(404);
});
