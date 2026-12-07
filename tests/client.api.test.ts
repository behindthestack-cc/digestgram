import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/client/api.js';

const respond = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

afterEach(() => vi.unstubAllGlobals());

describe('the client api errors', () => {
  it('carries what a failed call still cost, as an ApiError', async () => {
    respond(502, { error: 'The planner returned an invalid round.', costUsd: 0.06 });
    const err = await api.status().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toBe('The planner returned an invalid round.');
    expect((err as ApiError).costUsd).toBe(0.06);
  });

  it('has no cost when the body names none', async () => {
    respond(400, { error: 'Nope.' });
    const err = (await api.status().catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.costUsd).toBeUndefined();
  });
});
