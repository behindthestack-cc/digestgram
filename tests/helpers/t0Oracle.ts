import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Project } from '../../src/shared/types.js';

/**
 * Shared machinery of the T0 oracles (spec #38, ticket #39): a throwaway config and database,
 * the two real local projects loaded from their committed rows, and the fixed posts and window
 * every oracle uses. Importing this file points CONFIG_PATH at the throwaway config.
 */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-t0-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session'))
    .replace('apiKey: "${OPENROUTER_API_KEY}"', 'apiKey: "sk-or-test"'),
);

interface StoredRow {
  id: string;
  name: string;
  brief_json: string;
  seeds_json: string;
  settings_json: string;
  created_at: string;
  updated_at: string;
}

export const AI_PROJECT_ID = 'prj_mx9k23uqt3g65vmo';
export const PHP_PROJECT_ID = 'prj_mx9mrpusqokk72ho';

export function storedRows(): StoredRow[] {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests', 'fixtures', 'real-projects.json'), 'utf8'));
}

/** The two real projects, read back through the project module from the rows exactly as stored. */
export async function loadRealProjects(): Promise<{ label: string; project: Project }[]> {
  const { loadConfig } = await import('../../src/server/config.js');
  loadConfig();
  const { getDb } = await import('../../src/server/sqlite.js');
  const { getProject } = await import('../../src/server/projects.js');
  const db = getDb();
  for (const r of storedRows()) {
    db.prepare(
      `INSERT OR REPLACE INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(r.id, r.name, r.brief_json, r.seeds_json, r.settings_json, r.created_at, r.updated_at);
  }
  return [
    { label: 'ai-live-check', project: getProject(AI_PROJECT_ID)! },
    { label: 'php-news', project: getProject(PHP_PROJECT_ID)! },
  ];
}

/** A fixed batch of posts, worded like the bubble fixture's (tests/fixtures/bubble.ts). */
export const fixedTexts = [
  'The central bank published decision number 1 about rates and changed the reserve requirement.',
  'The central bank published decision number 2 about inflation and changed the reserve requirement.',
  'The central bank published decision number 3 about liquidity and changed the reserve requirement.',
];

/** The same batch in Russian, synthetic, so the writer's language detection sees Cyrillic. */
export const fixedTextsRu = [
  'Центральный банк опубликовал решение номер 1 по ставкам и изменил норматив резервирования.',
  'Центральный банк опубликовал решение номер 2 по инфляции и изменил норматив резервирования.',
  'Центральный банк опубликовал решение номер 3 по ликвидности и изменил норматив резервирования.',
];

export const fixedWindow = { windowFrom: '2025-03-13 12:00 UTC', windowTo: '2025-03-14 12:00 UTC' };

export const fixedChannels = [
  { title: 'Alpha', username: 'alpha', participants: 1200 },
  { title: 'Beta', username: 'beta', participants: 800 },
];

export function writerPosts(texts: string[]) {
  return texts.map((text, i) => ({
    key: `fixed:${i + 1}`,
    channel: i % 2 === 0 ? 'Alpha' : 'Beta',
    username: i % 2 === 0 ? 'alpha' : 'beta',
    date: 1741953600 + i * 3600,
    views: 1000 * (i + 1),
    importance: 5 - i,
    gist: `Gist of post ${i + 1}`,
    text,
  }));
}
