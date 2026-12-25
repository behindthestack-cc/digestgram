import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { whenFree } from '../scripts/scopeMeasure/inputs.js';
import { holdStore, openStore, spend } from '../scripts/scopeMeasure/store.js';

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'measure-')), 'store.jsonl');

/** Requests of one post each that the gateway charges `usd` for. */
const requests = (ids: number[], usd: number, asked: number[][] = []) => ({
  step: 'jev' as const,
  items: ids,
  size: 1,
  estimate: () => usd,
  call: async (batch: number[]) => {
    asked.push(batch);
    return { usd, answers: batch.map((id) => ({ id, value: 0.5 })) };
  },
});

describe('what the measurement pays', () => {
  it('never asks a post twice, also after a stop', async () => {
    const f = file();
    const asked: number[][] = [];
    await spend(openStore(f), { ...requests([1, 2], 0.001, asked), maxUsd: 1, q: 'q1' });
    await spend(openStore(f), { ...requests([1, 2, 3], 0.001, asked), maxUsd: 1, q: 'q1' });
    expect(asked).toEqual([[1], [2], [3]]);
    const store = openStore(f);
    expect(store.spent()).toBeCloseTo(0.003);
    expect([...store.answers('jev', 'q1').keys()]).toEqual([1, 2, 3]);
    expect(store.answers('jev', 'q2').size).toBe(0);
  });

  it('starts no request that could go over the limit, counting what earlier starts paid', async () => {
    const f = file();
    await spend(openStore(f), { ...requests([1, 2], 0.004), maxUsd: 0.01, q: 'q1' });
    const asked: number[][] = [];
    const result = await spend(openStore(f), { ...requests([3, 4], 0.001, asked), maxUsd: 0.01, q: 'q1' });
    // 0.008 paid: a request is taken to cost half as much again as estimated, so 0.0015 fits once.
    expect(asked).toEqual([[3]]);
    expect(result.stopped).toBe(true);
    expect(openStore(f).spent()).toBeCloseTo(0.009);
  });

  it('counts a request that got no answer as paid and asks its posts again', async () => {
    const f = file();
    const failing = { ...requests([1], 0.002), call: async () => Promise.reject(new Error('down')) };
    const result = await spend(openStore(f), { ...failing, maxUsd: 1, q: 'q1' });
    expect(result.failed).toBe(1);
    expect(openStore(f).spent()).toBeCloseTo(0.003);
    const asked: number[][] = [];
    await spend(openStore(f), { ...requests([1], 0.002, asked), maxUsd: 1, q: 'q1' });
    expect(asked).toEqual([[1]]);
  });

  it('counts an answer that lacks a post as one to ask again, though it was paid', async () => {
    const f = file();
    const call = async () => ({ usd: 0.002, answers: [{ id: 1, value: true }] });
    expect(await spend(openStore(f), { ...requests([1, 2], 0.002), size: 2, call, maxUsd: 1, q: 'q1' })).toEqual({ asked: 1, failed: 1, stopped: false });
    expect(openStore(f).spent()).toBeCloseTo(0.002);
  });

  it('keeps free for the next request what the dearest one of the start cost', async () => {
    const asked: number[][] = [];
    const dear = { ...requests([1, 2, 3], 0.001, asked), call: async (batch: number[]) => (asked.push(batch), { usd: 0.004, answers: batch.map((id) => ({ id, value: 0.5 })) }) };
    expect((await spend(openStore(file()), { ...dear, maxUsd: 0.01, q: 'q1' })).stopped).toBe(true);
    expect(asked).toEqual([[1], [2]]);
  });

  it('loses no line that follows one a stop cut off', () => {
    const f = file();
    fs.writeFileSync(f, '{"t":"done","id":"a","usd":0.001}\n{"t":"done","id":"b","us');
    openStore(f).add({ t: 'reserve', id: 'c', usd: 0.002 });
    expect(openStore(f).lines().map((l) => l.id)).toEqual(['a', 'c']);
  });

  it('lets one start pay at a time, also after one that was killed', () => {
    const f = file();
    fs.writeFileSync(`${f}.lock`, '99999999');
    holdStore(f);
    expect(() => holdStore(f)).toThrow('Another start');
  });
});

describe('a copy another process of the replay has just opened', () => {
  it('is opened again while it is locked, and any other fault is passed on', () => {
    let tries = 0;
    expect(whenFree(() => (++tries < 3 ? fail('database is locked') : 'open'))).toBe('open');
    expect(tries).toBe(3);
    expect(() => whenFree(() => fail('no such table'))).toThrow('no such table');
    expect(() => whenFree(() => fail('database is locked'), 2)).toThrow('locked');
  });
});
const fail = (why: string): never => {
  throw new Error(why);
};
