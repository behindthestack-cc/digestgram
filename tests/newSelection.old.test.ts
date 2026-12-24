import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { convertFrozenDb } from './helpers/frozenDb.js';

/** A new selection from a converted run of 0.3.x, whose thresholds are reconstructed or unknown (#85). */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-old-selection-'));
convertFrozenDb(tmp, 'frozen').close();
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({ storage: { dbPath: path.join(tmp, 'frozen.sqlite'), sessionPath: path.join(tmp, 'telegram.session') } }),
);

const db = await import('../src/server/db.js');
const { readSource } = await import('../src/server/selections/source.js');
const { previewSelection } = await import('../src/server/selections/preview.js');
const { startSelectionJob } = await import('../src/server/selections/job.js');
const { getConfig } = await import('../src/server/config.js');

afterAll(() => {
  db.getDb().close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function waitForRun(id: string) {
  while (db.getRun(id)!.status === 'running') await new Promise((r) => setTimeout(r, 10));
}

const selections = () =>
  db
    .getDb()
    .prepare("SELECT id FROM selections WHERE status <> 'being_made'")
    .all()
    .map((r) => r.id as string);

const unknownOne = () => {
  const id = selections().find((s) => {
    const source = readSource(s)!;
    return source.start.origins.relevanceThreshold === 'unknown' && db.listPosts(s).some((p) => p.jev?.keep);
  });
  if (!id) throw new Error('the frozen database has no selection with unknown thresholds');
  return readSource(id)!;
};

const make = async (from: string, settings: Parameters<typeof startSelectionJob>[1]) => {
  const job = startSelectionJob(from, settings);
  if (!job.ok) throw new Error(job.error);
  await waitForRun(job.runId);
  return job.selectionId;
};

describe('a selection whose thresholds nobody knows', () => {
  it('starts the form with the config’s values and says they aren’t known', () => {
    const source = unknownOne();
    const preview = previewSelection(source, source.start.settings, 'relevanceThreshold');
    expect(preview.settings.relevanceThreshold).toBe(0.55);
    expect(preview.known.relevanceThreshold).toBe(false);
    expect(preview.posts.kept).toBe(preview.before.posts);
  });

  it.each([0.05, 0.95])('shows kept posts above the line and dropped ones below it, also when the config says %d', (relevanceThreshold) => {
    const before = getConfig().selection.relevanceThreshold;
    getConfig().selection.relevanceThreshold = relevanceThreshold;
    try {
      const source = unknownOne();
      const { above, below } = previewSelection(source, source.start.settings, 'relevanceThreshold').examples;
      expect(above.length).toBeGreaterThan(0);
      expect(above.map((p) => p.keep)).toEqual(above.map(() => true));
      expect(below.map((p) => p.keep)).toEqual(below.map(() => false));
    } finally {
      getConfig().selection.relevanceThreshold = before;
    }
  });

  it('is copied as it is when nothing is changed, and what was unknown stays so', async () => {
    const source = unknownOne();
    const id = await make(source.selectionId, source.start.settings);
    expect(db.listPosts(id).map((p) => p.jev)).toEqual(db.listPosts(source.selectionId).map((p) => p.jev));
    expect(db.selectionSnapshot(id)!.thresholds).toEqual(source.snapshot!.thresholds);
  });

  it('records the values that were applied once something is changed', async () => {
    const source = unknownOne();
    const id = await make(source.selectionId, { ...source.start.settings, relevanceThreshold: 0.9 });
    expect(db.selectionSnapshot(id)!.thresholds).toEqual({
      relevanceThreshold: { origin: 'recorded', recorded: 0.9 },
      minSignal: { origin: 'recorded', recorded: source.start.settings.minSignal },
    });
    expect(db.getDb().prepare('SELECT name FROM selections WHERE id = ?').get(id)!.name).toBe('Relevance from 0.90');
  });
});
