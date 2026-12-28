import { describe, expect, it, vi } from 'vitest';
import { asks, call, llm, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, forget, message, readers, report, telegram, walk } from './helpers/refreshWorld.js';
import type { NewsView } from '../src/shared/findingNews.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
  const { registerFindingNews } = await import('../src/server/findingNews/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerFindings, registerFindingNews, registerRefresh);
});

/** What is new in the findings of a repeated analysis (#164), over the HTTP API. */

const news = async (id: string, query = '') => (await call<{ news: NewsView | null }>('GET', `/api/analyses/${id}/news${query}`)).body.news;
const groupsOf = (view: NewsView) => Object.values(view.marks).map((m) => m.group).sort();
const sql = async () => (await import('../src/server/sqlite.js')).getDb();

async function chain(change: () => void = () => {}, exclude: number[] = []) {
  const first = await walk();
  const analysisId = await ask(first.selectionId);
  if (exclude.length) await call('POST', `/api/analyses/${analysisId}/findings/exclude`, { numbers: exclude, reason: 'no' });
  change();
  forget();
  const view = await refresh(first.collectionId);
  expect(view.state, JSON.stringify(view.steps)).toBe('done');
  return { first: analysisId, second: madeOf(view, 'analysis'), collectionId: madeOf(view, 'collection') };
}

const UNFIT = 'Nothing is compared. The posts of one of the two no longer split into the parts that were stored for it.';
const all = (n: number) => ({ now: n, before: n, excludedNow: 0, excludedBefore: 0 });

describe('what is new in the findings', () => {
  it('says nothing of an analysis without a line', async () => {
    const first = await walk();
    expect(await news(await ask(first.selectionId))).toBeNull();
  });

  it('finds nothing new with the same posts and the same answers', async () => {
    const { first, second } = await chain();
    const view = (await news(second))!;
    expect(view.since.id).toBe(first);
    expect(view.notCompared).toBeNull();
    expect(groupsOf(view)).toEqual(Array(8).fill('known'));
    expect(view.only).toEqual([]);
    expect(view.counts).toEqual([{ group: 'known', ...all(8) }]);
  });

  it('says what a new post, an edited post and a post no longer returned gave', async () => {
    const { second } = await chain(() => {
      const [alpha, beta] = telegram.channels as [(typeof telegram.channels)[0], (typeof telegram.channels)[0]];
      alpha.posts[0] = message(1, `Now otherwise: ${report(13)}`, 1);
      alpha.posts.splice(2, 1);
      beta.posts.push(message(9, report(9), 0));
    });
    const view = (await news(second))!;
    expect(groupsOf(view)).toEqual([...Array(6).fill('known'), 'new_edited', 'new_post']);
    expect(view.only.map((o) => o.group).sort()).toEqual(['gone_edited', 'gone_not_returned']);
    expect(view.counts.reduce((n, c) => n + c.now, 0)).toBe(8);
    expect(view.counts.reduce((n, c) => n + c.before, 0)).toBe(8);
  });

  it('tells a changed number from an edit that changed none, and has both versions of the post', async () => {
    const was = report(6);
    const { first, second } = await chain(() => {
      const [alpha, beta] = telegram.channels as [(typeof telegram.channels)[0], (typeof telegram.channels)[0]];
      // The reader quotes the first 20 characters: “Report 1: the ferrie”, “Report 6: …”.
      alpha.posts[0] = message(1, report(1).replace('Report 1:', 'Report 40:'), 1);
      beta.posts[0] = message(1, `${was} It is not so.`, 1);
    });
    const view = (await news(second))!;
    expect(view.counts.map((c) => [c.group, c.now, c.before])).toEqual([['known', 6, 6], ['known_edited', 1, 1], ['new_edited', 1, 0], ['gone_edited', 0, 1]]);
    const edited = Object.entries(view.marks).find(([, m]) => m.group === 'known_edited')!;
    const versions = (query: string) => call<{ before: string; now: string }>('GET', `/api/analyses/${second}/news/versions?${query}`);
    expect((await versions(`since=${first}&of=now&finding=${edited[0]}`)).body).toEqual({ before: was, now: `${was} It is not so.` });
    expect((await versions(`since=${first}&of=before&finding=${edited[1].same}`)).body).toEqual({ before: was, now: `${was} It is not so.` });
    for (const wrong of [`since=${second}&finding=1`, `since=${first}&finding=999`, `since=${first}&finding=x`, '']) expect((await versions(wrong)).status, wrong).toBe(404);
  });

  it('keeps what is excluded excluded, and counts it', async () => {
    const { second } = await chain(undefined, [1]);
    const view = (await news(second))!;
    expect(view.counts).toEqual([{ group: 'known', now: 8, before: 8, excludedNow: 1, excludedBefore: 1 }]);
    expect(Object.values(view.marks).some((m) => m.excludedBefore)).toBe(false);
  });

  it('compares nothing where the question differs, and names what does', async () => {
    const { second } = await chain();
    (await sql()).prepare("UPDATE analyses SET snapshot = json_set(snapshot, '$.question.recorded', 'What else?') WHERE id = ?").run(second);
    const view = (await news(second))!;
    expect(view.notCompared).toContain('What differs: the question.');
    expect(view.marks).toEqual({});
    expect(view.counts).toEqual([]);
  });

  it.each(['first', 'second'] as const)('compares nothing where the stored parts of the %s no longer fit its posts, and keeps the rest (#210)', async (broken) => {
    const two = await chain();
    const d = await sql();
    d.prepare("UPDATE analyses SET status = 'unfinished' WHERE id = ?").run(two[broken]);
    // One part too many: the second took everything over and has no part of its own.
    d.prepare("INSERT INTO analysis_parts (analysis_id, number, posts, state) VALUES (?, 99, 1, 'read')").run(two[broken]);
    const res = await call<{ news: NewsView }>('GET', `/api/analyses/${two.second}/news`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.news).toMatchObject({ notCompared: UNFIT, counts: [], marks: {}, since: { id: two.first } });
  });

  it('says when only the model differs that every post was read again', async () => {
    const { second } = await chain();
    const db = await sql();
    db.prepare("UPDATE analyses SET snapshot = json_set(snapshot, '$.models.reader.recorded', 'other/reader') WHERE id = ?").run(second);
    db.prepare('DELETE FROM taken_over_posts WHERE analysis_id = ?').run(second);
    const view = (await news(second))!;
    expect(view.notCompared).toBeNull();
    expect(view.readAgain).toEqual(['the reader model']);
  });

  it('names what was other than two refreshes back, also where findings were taken over since', async () => {
    const { first, collectionId } = await chain();
    const db = await sql();
    db.prepare("UPDATE analyses SET snapshot = json_set(snapshot, '$.temperature.recorded', 0.9) WHERE id = ?").run(first);
    const third = madeOf(await refresh(collectionId), 'analysis');
    expect((await news(third))!.readAgain).toEqual([]);
    expect((await news(third, `?since=${first}`))!.readAgain).toEqual(['the temperature']);
  });

  it('asks no model and no reader, and can compare with an earlier one of the line', async () => {
    const { first, second, collectionId } = await chain();
    const again = await refresh(collectionId);
    const third = madeOf(again, 'analysis');
    vi.mocked(llm.chat).mockClear();
    readers.texts = [];
    const view = (await news(third, `?since=${first}`))!;
    expect(view.choices.map((c) => c.id)).toEqual([second, first]);
    expect(view.since.id).toBe(first);
    expect(view.counts).toEqual([{ group: 'known', ...all(8) }]);
    expect(llm.chat).not.toHaveBeenCalled();
    expect(readers.texts).toEqual([]);
  });
});

describe('a refreshed digest', () => {
  it('leads to what changed in the posts', async () => {
    const first = await walk(undefined, 'digest');
    const view = await refresh(first.collectionId);
    const digest = madeOf(view, 'digest');
    const got = await call<{ changes: { before: string; now: string } }>('GET', `/api/digests/${digest}/changes`);
    expect(got.body.changes).toEqual({ before: first.collectionId, now: madeOf(view, 'collection') });
    const old = await call<{ changes: unknown }>('GET', `/api/digests/${first.run.digestId}/changes`);
    expect(old.body.changes).toBeNull();
  });
});
