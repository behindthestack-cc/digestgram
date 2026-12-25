// A collection of a converted database, with a fake Telegram that serves what it holds (#161).
import { expect } from 'vitest';
import { setWorld, tmp, type World } from '../fixtures/bubble.js';
import { convertFrozenDb, FROZEN_SQL } from './frozenDb.js';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openUpToDate } from '../../src/server/upgrade.js';
import { call, db, refresh } from './refreshApp.js';
import type { RefreshPreview } from '../../src/shared/refresh.js';

/** Puts the database of a release at the path the app of this test file reads, converted. */
export function converted(sqlFile = FROZEN_SQL): void {
  if (sqlFile === FROZEN_SQL) return convertFrozenDb(tmp, 'test').close();
  const file = path.join(tmp, 'test.sqlite');
  const old = new DatabaseSync(file);
  old.exec(fs.readFileSync(sqlFile, 'utf8'));
  old.close();
  openUpToDate(file).close();
}

/** Every collection of the database that a walk made and that can be refreshed. */
export async function refreshEveryCollection() {
  const ids = db.getDb().prepare("SELECT id, project_id FROM collections WHERE status <> 'being_made' ORDER BY created_at").all() as { id: string }[];
  expect(ids.length).toBeGreaterThan(0);
  let assumed = 0;
  for (const { id } of ids) {
    const channels = db.listChannels(id);
    const posts = db.postsInReadingOrder(id);
    if (channels.length === 0 || posts.length === 0) continue;
    const rows = db.getDb().prepare('SELECT channel_tg_id, text FROM collection_posts WHERE collection_id = ? ORDER BY msg_id').all(id) as Record<string, string>[];
    const world: World = { channels: {}, similar: {}, posts: {} };
    for (const c of channels) {
      if (!c.username) continue;
      world.channels[c.username] = { tgId: c.tgId, username: c.username, title: c.title, participants: c.participants ?? 1, verified: false, about: c.about ?? '', entity: { id: c.tgId } };
      world.similar[c.username] = [];
      world.posts[c.username] = rows.filter((r) => r.channel_tg_id === c.tgId).map((r) => ({ text: r.text!, views: 1000 }));
    }
    setWorld(world);
    const preview = await call<RefreshPreview>('POST', `/api/collections/${id}/refresh/preview`, { channels: 'same' });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    for (const a of preview.body.assumed) expect([a.what, a.used, a.from].every((x) => x !== ''), JSON.stringify(a)).toBe(true);
    assumed += preview.body.assumed.length;
    let view = await refresh(id, { channels: 'same' });
    while (view.state === 'asking') {
      const res = await call('POST', `/api/refreshes/${view.id}/go-on`);
      expect(res.status).toBe(202);
      view = await (await import('./refreshApp.js')).settled(view.id);
    }
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
  }
  return { assumed };
}
