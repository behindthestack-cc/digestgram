import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** The A/B script opens the database it is pointed at read-only, so evaluating can't damage data (story 72). */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-ab-ro-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(dir, 'config.yaml');
fs.writeFileSync(process.env.CONFIG_PATH, real.replace('./data/digestgram.sqlite', path.join(dir, 'source.sqlite')).replace('./data/telegram.session', path.join(dir, 'telegram.session')));

const db = await import('../src/server/db.js');
const { openReadOnlyDb } = await import('../src/server/sqlite.js');

describe('openReadOnlyDb', () => {
  it('reads a stored run from a copy and refuses every write', () => {
    const project = db.createProject({
      name: 'Bubble',
      brief: { description: 'About things' },
      seeds: [],
      settings: { depth: 1, lookbackHours: 24, postsPerChannel: 10, maxChannels: 10, maxSimilar: 5, language: 'en', reasoningEffort: null },
    } as never);
    const runId = db.createRun(project.id, db.emptyStats());
    db.getDb().exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const copy = path.join(dir, 'copy.sqlite');
    fs.copyFileSync(path.join(dir, 'source.sqlite'), copy);

    openReadOnlyDb(copy);
    expect(db.getRun(runId)?.id).toBe(runId);
    expect(db.getProject(project.id)?.name).toBe('Bubble');
    expect(() => db.setSetting('k', 'v')).toThrow(/readonly/i);
    expect(() => db.createRun(project.id, db.emptyStats())).toThrow(/readonly/i);
  });

  it('fails on a missing file instead of creating it', () => {
    const missing = path.join(dir, 'missing.sqlite');
    expect(() => openReadOnlyDb(missing)).toThrow();
    expect(fs.existsSync(missing)).toBe(false);
  });
});
