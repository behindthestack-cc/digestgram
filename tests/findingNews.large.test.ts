import { describe, expect, it } from 'vitest';
import { asks, call, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, walk } from './helpers/refreshWorld.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerFindingNews } = await import('../src/server/findingNews/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerFindingNews, registerRefresh);
});

/** 3,500 findings on each side are compared in under 500 ms of processor time (#164). */

describe('comparing large analyses', () => {
  it('takes under 500 ms of processor time', async () => {
    const first = await walk();
    const before = await ask(first.selectionId);
    const view = await refresh(first.collectionId);
    const after = madeOf(view, 'analysis');
    const { getDb } = await import('../src/server/sqlite.js');
    const d = getDb();
    const columns = (table: string, without: string[]) =>
      (d.prepare('SELECT name FROM pragma_table_info(?)').all(table) as { name: string }[]).map((c) => c.name).filter((n) => !without.includes(n)).join(', ');
    const posts = columns('collection_posts', ['id', 'msg_id', 'text']);
    const verdicts = columns('selection_posts', ['post_id']);
    const findings = columns('findings', ['id', 'post_id', 'number', 'position', 'quote']);
    d.exec('BEGIN');
    for (const [side, analysis] of [before, after].entries()) {
      const { selection_id, collection_id } = d.prepare('SELECT a.selection_id, s.collection_id FROM analyses a JOIN selections s ON s.id = a.selection_id WHERE a.id = ?').get(analysis) as Record<string, string>;
      const model = d.prepare('SELECT id FROM collection_posts WHERE collection_id = ? ORDER BY id LIMIT 1').get(collection_id!) as { id: number };
      const finding = d.prepare('SELECT id FROM findings WHERE analysis_id = ? LIMIT 1').get(analysis) as { id: number };
      const post = d.prepare(`INSERT INTO collection_posts (${posts}, msg_id, text) SELECT ${posts}, ?, ? FROM collection_posts WHERE id = ?`);
      const verdict = d.prepare(`INSERT INTO selection_posts (${verdicts}, post_id) SELECT ${verdicts}, ? FROM selection_posts WHERE selection_id = ? AND post_id = ?`);
      const add = d.prepare(`INSERT INTO findings (${findings}, post_id, number, position, quote) SELECT ${findings}, ?, ?, ?, ? FROM findings WHERE id = ?`);
      const taken = d.prepare("INSERT INTO taken_over_posts (analysis_id, post_id, from_analysis_id, from_name, read_at) VALUES (?, ?, 'x', 'x', 'x')");
      let number = Number((d.prepare('SELECT count(*) AS n FROM findings WHERE analysis_id = ?').get(analysis) as { n: number }).n);
      for (let i = 0; i < 1750; i++) {
        const text = `Post ${i} says that the harbour of the town keeps number ${i * 7} crates for the winter, and that the council ${i} agrees.`;
        const id = Number(post.run(1000 + i, i % 10 === 0 && side === 1 ? `${text} Edited.` : text, model.id).lastInsertRowid);
        verdict.run(id, selection_id!, model.id);
        taken.run(analysis, id);
        for (const quote of [text.slice(0, 40), side === 1 && i % 3 === 0 ? 'the council agrees to it all' : text.slice(50)]) {
          number++;
          add.run(id, number, number, quote, finding.id);
        }
      }
    }
    d.exec('COMMIT');
    const started = process.cpuUsage();
    const got = await call<{ news: { counts: { now: number; before: number }[] } }>('GET', `/api/analyses/${after}/news`);
    const used = process.cpuUsage(started);
    const ms = (used.user + used.system) / 1000;
    console.log(`compared in ${Math.round(ms)} ms of processor time`);
    expect(got.body.news.counts.reduce((n, c) => n + c.now, 0)).toBeGreaterThanOrEqual(3500);
    expect(got.body.news.counts.reduce((n, c) => n + c.before, 0)).toBeGreaterThanOrEqual(3500);
    expect(ms).toBeLessThan(500);
  }, 60_000);
});
