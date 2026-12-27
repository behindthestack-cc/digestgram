// An investigation with every kind of step, to be refreshed, for the tests of where one stops (#161).
// `investigation` asks the routes of projects, startRun, newSelection, questions and analyses, so a test
// that uses it names those in `asks` (refreshApp.ts).
import { expect, vi } from 'vitest';
import { setWorld, waitForRun } from '../fixtures/bubble.js';
import { asked, call, db, llm, post, seen, walked, world } from './refreshApp.js';

export const NEW = 'A third crane was set up on the quay this week to unload the grain ships.';

/** A walk, a selection of the walk's one, a question and a digest of it. */
export async function investigation() {
  const first = await walked();
  const started = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${first.selectionId}/selections`, {
    criteria: { coverage: ['the quay', 'the gate'] },
    name: 'With the gate',
  });
  expect(started.status, JSON.stringify(started.body)).toBe(202);
  await ended(started.body.runId);
  await asked(started.body.selectionId);
  const digest = await call<{ runId: string }>('POST', `/api/selections/${started.body.selectionId}/digests`, {});
  expect(digest.status, JSON.stringify(digest.body)).toBe(202);
  await ended(digest.body.runId);
  // One post is new and one is gone, so that every step has something to ask and costs no more than before.
  const next = world();
  next.posts.beta = [post(NEW)];
  setWorld(next);
  seen.readers = [];
  seen.digestReaders = [];
  vi.mocked(llm.decide).mockClear();
  return first;
}

async function ended(runId: string) {
  const run = await waitForRun(db, runId);
  expect(run.status, run.error ?? '').toBe('done');
}

/** The texts Jev was asked about. */
export const jevTexts = () => vi.mocked(llm.decide).mock.calls.flatMap(([o]) => (o as unknown as { state: { posts: { text: string }[] } }).state.posts.map((p) => p.text));
