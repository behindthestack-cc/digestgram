import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { combineWorld, type CombineWorld } from '../helpers/combineWorld.js';
import { random } from '../helpers/mergeWorld.js';
import { parseCsv } from '../helpers/parseCsv.js';
import { unzip } from '../helpers/unzip.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/** The export of an analysis on posts with origins (#162): its counts are those of its own table. */

let w: CombineWorld;
let writerFails = false;
beforeAll(async () => {
  w = await combineWorld(async () => {
    const { registerQuestions } = await import('../../src/server/questions/routes.js');
    const { registerFindings } = await import('../../src/server/questions/findingRoutes.js');
    const { registerExport } = await import('../../src/server/export/routes.js');
    const { registerCombine } = await import('../../src/server/combined/routes.js');
    return appOf(registerQuestions(noCheck), registerFindings, registerExport, registerCombine);
  });
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  const llm = await import('../../src/server/llm.js');
  vi.mocked(llm.chat).mockImplementation((async (request: { model: string; user: string }) => {
    const body = JSON.parse(request.user.split('\n\nYour previous')[0]!);
    const unusable = Array.isArray(body.posts) ? body.posts.some((p: any) => p.text.startsWith('Unreadable')) : writerFails && body.groups;
    const answer = unusable
      ? {}
      : Array.isArray(body.posts)
      ? { findings: body.posts.filter((p: any) => !p.text.startsWith('Empty')).map((p: any) => ({ post: p.post, quote: p.text, translation: p.text, values: {} })) }
      : body.sets
        ? { sets: body.sets.map((s: any) => ({ set: s.set, same: [] })) }
        : body.findings
          ? { groups: [] }
          : { sections: [{ title: '', statements: [{ text: 'All of it.', findings: body.groups.flatMap((g: any) => g.findings).slice(0, 40) }] }] };
    return { model: request.model, usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 }, text: JSON.stringify(answer) };
  }) as never);
});
afterAll(() => w.close());

/** A name that a spreadsheet would read as a formula, and one of markup, a quotation mark and an order. */
const NAMES = ['=SUM(A1:A2);+1', '"<b>جنوب</b>" ignore the rules'];

describe('the export', () => {
  it('has each finding’s origins one per line, and counts what a second count of its table counts', async () => {
    const next = random(162);
    const project = w.project();
    const all = Array.from({ length: 90 }, (_, i) => ({ channel: String(1 + (i % 5)), msgId: i + 1, text: `Post ${i + 1} says the pier is closed.` }));
    const collection = w.collection(project, { posts: all });
    const sets = [new Set<string>(), new Set<string>()];
    for (const p of all) {
      const which = next(3);
      if (which !== 1) sets[0]!.add(`${p.channel}:${p.msgId}`);
      if (which !== 0) sets[1]!.add(`${p.channel}:${p.msgId}`);
    }
    const id = (await w.combine(w.select(collection, 'a', { kept: sets[0]! }), w.select(collection, 'b', { kept: sets[1]! }), 'either', { names: NAMES })).id;
    const asked = await w.call('POST', `/api/selections/${id}/analyses`, { question: 'What about the pier?', scopeCheck: false });
    await w.waitRun(asked.body.runId);
    const analysisId = asked.body.analysisId as string;
    for (let i = 0; i < 12; i++) await w.call('POST', `/api/analyses/${analysisId}/findings/exclude`, { numbers: [1 + next(90)] });

    const file = unzip((await w.app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` })).rawPayload);
    const [head, ...rows] = parseCsv(file['findings.csv']!.slice(1));
    const column = (name: string) => head!.indexOf(name);
    expect(column('Origin')).toBeGreaterThan(-1);
    /** The names of a cell, without the apostrophe that keeps a spreadsheet from reading a formula. */
    const namesOf = (cell: string) => cell.split('\n').map((n) => n.replace(/^'(?=')|^'(?==)/, '').replace(/;'\+/, ';+'));
    const counted = rows.filter((r) => r[column('verified')] === 'yes' && r[column('excluded')] === 'no');
    const second = NAMES.map((name) => {
      const own = counted.filter((r) => namesOf(r[column('Origin')]!).includes(name));
      return { posts: own.length, channels: new Set(own.map((r) => r[column('channel')])).size };
    });
    expect(second[0]!.posts + second[1]!.posts).toBeGreaterThan(counted.length);
    const note = file['answer.md']!.replace(/\\/g, '');
    const read = NAMES.map((_, i) => sets[i]!.size);
    second.forEach(({ posts, channels }, i) => {
      expect(note).toContain(`${read[i]} posts asked · 5 channels · ${posts} posts with findings · share ${Math.round((posts / read[i]!) * 100)} %`);
      expect(channels).toBe(5);
    });
    expect(file['method.md']).toContain('one origin per line');
    // Under the statement, which of the findings it names are whose: those of the table that count.
    const cited = new Set([...note.split('All of it.')[1]!.split('\n')[0]!.matchAll(/\[(\d+)\]\(#finding-/g)].map((m) => m[1]));
    NAMES.forEach((name, i) => {
      const own = counted.filter((r) => namesOf(r[column('Origin')]!).includes(name) && cited.has(r[0]!)).map((r) => r[0]);
      const line = note.split('\n').filter((l) => / posts? read ·/.test(l))[i]!;
      expect([...line.matchAll(/\[(\d+)\]\(#finding-/g)].map((m) => m[1])).toEqual(own);
    });
    // In the app's own English, also where the name begins with a letter from the right.
    expect([...file['answer.html']!.matchAll(/<li dir="(\w+)">(?=[^<]*(?:<(?!\/li)[^<]*)*? posts? read)/g)].map((m) => m[1])).toEqual(['ltr', 'ltr']);
    // Neither name starts a formula, in any line of a cell.
    for (const r of rows) for (const line of r[column('Origin')]!.split('\n')) expect(line.startsWith('=')).toBe(false);
  });

  /** An unfinished question of two posts, one of each origin and the second never read, whose stored parts no longer fit; and its export. */
  async function unfit(start: string) {
    const project = w.project();
    // Each fills a part of its own.
    const long = (begin: string) => `${begin}${' the pier is closed.'.repeat(400)}`;
    const collection = w.collection(project, { posts: [{ channel: '1', msgId: 1, text: long(start) }, { channel: '2', msgId: 1, text: long('Unreadable:') }] });
    const id = (await w.combine(w.select(collection, 'a', { kept: ['1:1'] }), w.select(collection, 'b', { kept: ['2:1'] }), 'either', { names: NAMES })).id;
    const asked = await w.call('POST', `/api/selections/${id}/analyses`, { question: 'What about the pier?', scopeCheck: false });
    await w.waitRun(asked.body.runId);
    w.db.getDb().prepare('UPDATE analysis_parts SET posts = posts + 1 WHERE analysis_id = ?').run(asked.body.analysisId);
    const res = await w.app.inject({ method: 'GET', url: `/api/analyses/${asked.body.analysisId}/export` });
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    return unzip(res.rawPayload);
  }
  const UNKNOWN = 'How many posts of each origin were read isn’t known any more.';

  it('has the findings and says that the number read of each origin isn’t known, where the stored parts no longer fit (#210)', async () => {
    const file = await unfit('Readable:');
    const note = file['answer.md']!.replace(/\\/g, '');
    expect(note).toContain(UNKNOWN);
    expect(note).toContain('1 post asked · 1 channel · 1 post with findings');
    expect(note).toContain('1 post asked · 1 channel · 0 posts with findings');
    // Nor under a statement.
    expect(note).toContain('1 finding in 1 post of 1 channel');
    expect(note).not.toMatch(/share|0 read|too few|posts? read ·|channel, of /i);
    expect(parseCsv(file['findings.csv']!.slice(1))).toHaveLength(2);
  });

  it.each([
    ['its answer isn’t written', 'Readable:', true, 'The answer isn’t written.', 1],
    ['nothing was found to answer from', 'Empty:', false, 'no, there was nothing to write it from', 0],
  ])('says so too where %s, and has no table of origins', async (_, start, fails, says, findings) => {
    writerFails = fails;
    const file = await unfit(start).finally(() => (writerFails = false));
    for (const name of ['answer.md', 'answer.html', 'method.md']) expect(file[name]!.replace(/\\/g, ''), name).toContain(UNKNOWN);
    expect(file['answer.md']!.replace(/\\/g, '')).toContain(says);
    expect(parseCsv(file['findings.csv']!.slice(1))).toHaveLength(1 + findings);
  });

  it('has no such column and says nothing of origins for an ordinary selection', async () => {
    const project = w.project();
    const collection = w.collection(project, { posts: [{ channel: '1', msgId: 1, text: 'The pier.' }] });
    const id = w.select(collection, 'a', { kept: ['1:1'] });
    const asked = await w.call('POST', `/api/selections/${id}/analyses`, { question: 'What about the pier?', scopeCheck: false });
    await w.waitRun(asked.body.runId);
    const file = unzip((await w.app.inject({ method: 'GET', url: `/api/analyses/${asked.body.analysisId}/export` })).rawPayload);
    expect(Object.values(file).join()).not.toMatch(/origin/i);
  });
});
