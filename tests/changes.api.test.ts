// What changed between two collections of a line (#163), over the HTTP API with a fake Telegram that
// answers otherwise the second time.
import { describe, expect, it } from 'vitest';
import { call, refresh, madeOf } from './helpers/refreshApp.js';
import { message, report, telegram, walk, portProject, remove, rows } from './helpers/refreshWorld.js';
import type { Changes } from '../src/shared/changes.js';

export async function changes(a: string, b: string) {
  const { status, body } = await call<{ changes: Changes }>('GET', `/api/changes/${a}/${b}`);
  expect(status, JSON.stringify(body)).toBe(200);
  return body.changes;
}

async function again(collectionId: string, choice: object = {}) {
  const view = await refresh(collectionId, choice);
  expect(view.state, JSON.stringify(view.steps)).toBe('done');
  return madeOf(view, 'collection');
}

const alpha = () => telegram.channels[0]!;

describe('what changed between two collections', () => {
  it('says that nothing changed where Telegram answers the same', async () => {
    const first = await walk();
    const second = await again(first.collectionId);

    const got = await changes(second, first.collectionId);

    // The earlier reading is always the first side.
    expect([got.earlier.id, got.later.id]).toEqual([first.collectionId, second]);
    expect(got.posts).toMatchObject({ new: 0, edited: 0, gone: 0, same: 8, notComparable: [] });
    expect(got.headline).toBe('Nothing changed');
    expect(got.channels.map((c) => c.state)).toEqual(['both', 'both']);
  });

  it('names new, edited and no longer returned posts', async () => {
    const first = await walk();
    alpha().posts = [...alpha().posts.filter((p) => p.id !== 3), message(9, report(30), 0)];
    alpha().posts.find((p) => p.id === 2)!.text = 'Report 2 was corrected.';
    const second = await again(first.collectionId);

    const got = await changes(first.collectionId, second);

    expect(got.posts).toMatchObject({ new: 1, edited: 1, gone: 1, same: 6, notComparable: [] });
    expect(got.headline).toBe('1 new post, 1 edited, 1 no longer returned by Telegram');
  });
});
