import { beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { channel, patchedConfig, setWorld, tmp, waitForRun, type Pipeline } from './fixtures/bubble.js';
import { buildFrozenDb, FROZEN_050_SQL } from './helpers/frozenDb.js';

/** “Run now” of a project that release 0.5.0 left (#114): converted, it gets its digest as before. */

const frozen = buildFrozenDb(tmp, FROZEN_050_SQL);
frozen.close();
fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig([[path.join(tmp, 'test.sqlite'), frozen.file]]));

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];

beforeAll(async () => {
  db = await import('../src/server/db.js');
  startRun = (await import('../src/server/pipeline/run.js')).startRun;
  llm = await import('../src/server/llm.js');
});

const storedSettings = (id: string) => (db.getDb().prepare('SELECT settings_json FROM projects WHERE id = ?').get(id) as { settings_json: string }).settings_json;

describe('a project converted from 0.5.0', () => {
  it('has no choice, gets its digest with “Run now” and keeps its settings byte for byte', async () => {
    const project = db.listProjects().find((p) => p.seeds.length > 0)!;
    const before = storedSettings(project.id);
    expect(before).not.toContain('thenRun');
    // Its seeds, each with one post that the fake Jev keeps.
    setWorld({
      channels: Object.fromEntries(project.seeds.map((s) => [s.username!, channel(s.tgId, s.username!, s.title)])),
      similar: {},
      posts: Object.fromEntries(project.seeds.map((s) => [s.username!, [{ text: `The council of ${s.title} said that the new quay opens in spring.`, views: 100 }]])),
    });

    const run = await waitForRun(db, (await startRun(project.id)).runId);

    expect(run.status, run.error ?? '').toBe('done');
    expect(run.digestId).not.toBeNull();
    expect(storedSettings(project.id)).toBe(before);
    const asked = vi.mocked(llm.chat).mock.calls.map(([o]) => o.system!.slice(0, 30));
    expect(asked.map((s) => (s.startsWith('You are the filtering editor') ? 'reader' : s.startsWith('You are a proofreader') ? 'proofreader' : 'writer'))).toEqual(['reader', 'writer', 'proofreader']);
  });
});
