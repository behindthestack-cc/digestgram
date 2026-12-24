// The events of a run.

import type { Id, RunEvent } from '../../shared/types.js';
import { getDb, json, type Row } from '../sqlite.js';

export function appendEvent(runId: Id, ev: Omit<RunEvent, 'id' | 'ts'>): RunEvent {
  const ts = Date.now();
  const res = getDb()
    .prepare('INSERT INTO run_events (run_id, ts, type, level, message, data_json) VALUES (?, ?, ?, ?, ?, ?)')
    .run(runId, ts, ev.type, ev.level, ev.message, ev.data ? JSON.stringify(ev.data) : null);
  return { id: Number(res.lastInsertRowid), ts, ...ev };
}

export function listEvents(runId: Id, afterId = 0): RunEvent[] {
  const rows = getDb()
    .prepare('SELECT * FROM run_events WHERE run_id = ? AND id > ? ORDER BY id ASC LIMIT 2000')
    .all(runId, afterId) as Row[];
  return rows.map((r) => ({
    id: Number(r.id),
    ts: r.ts as number,
    type: r.type as RunEvent['type'],
    level: r.level as RunEvent['level'],
    message: r.message as string,
    data: json<Record<string, unknown> | undefined>(r.data_json, undefined),
  }));
}
