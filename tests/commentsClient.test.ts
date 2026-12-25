import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/client/api.js';
import { commentsApi } from '../src/client/comments/api.js';

/** The page of a set asks for it every two seconds while a run goes (#126). The browser may store none of it. */

const answers = (...responses: Response[]) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => responses.shift()!);
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
const answer = (tag: string, id: string) => new Response(JSON.stringify({ set: { id } }), { status: 200, headers: { etag: tag } });

afterEach(() => vi.unstubAllGlobals());

describe('asking for a set again', () => {
  it('sends the tag of what the page holds, and keeps that while nothing changed', async () => {
    const fetch = answers(answer('W/"one"', 'cms_1'), new Response(null, { status: 304 }), answer('W/"two"', 'cms_1'));
    const first = await commentsApi.set('cms_1', null);
    expect(first.set.id).toBe('cms_1');
    expect(new Headers(fetch.mock.calls[0]![1]?.headers).has('if-none-match')).toBe(false);
    expect(await commentsApi.set('cms_1', first)).toBe(first);
    expect(new Headers(fetch.mock.calls[1]![1]?.headers).get('if-none-match')).toBe('W/"one"');
    expect((await commentsApi.set('cms_1', first)).tag).toBe('W/"two"');
  });

  it('says that the set is gone as every call does', async () => {
    answers(new Response(JSON.stringify({ error: 'Comment set not found.' }), { status: 404 }));
    const err = await commentsApi.set('cms_1', null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(404);
  });
});
