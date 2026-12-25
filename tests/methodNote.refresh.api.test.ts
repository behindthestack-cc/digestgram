import { describe, expect, it } from 'vitest';
import { app, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, walk } from './helpers/refreshWorld.js';
import { unzip } from './helpers/unzip.js';

/** What the method note of an export says of a refreshed collection (#165). */

const methodOf = async (analysisId: string) => {
  const res = await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` });
  expect(res.statusCode, res.body).toBe(200);
  return unzip(res.rawPayload)['method.md']!;
};

describe('the method note of a refreshed collection', () => {
  it('says what it is the refresh of, and claims no walk where the same channels were read again', async () => {
    const first = await walk();
    const before = await ask(first.selectionId);
    const original = await methodOf(before);
    expect(original).toContain('The walk began at the seed channels');
    expect(original).not.toContain('Refresh of');

    const walked = await refresh(first.collectionId);
    const anew = await methodOf(madeOf(walked, 'analysis'));
    expect(anew).toContain('The walk began at the seed channels');
    expect(anew).toMatch(/Refresh of: the collection of \d{4}-\d\d-\d\d \d\d:\d\d UTC/);

    const same = await refresh(first.collectionId, { channels: 'same' });
    const read = await methodOf(madeOf(same, 'analysis'));
    expect(read).not.toContain('The walk began');
    expect(read).toContain('No walk: it read the same channels as the collection it is a refresh of. Their depth and how they were found are those of that collection’s walk.');
  });
});
