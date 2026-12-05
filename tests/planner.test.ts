import { describe, expect, it } from 'vitest';
import { applySeedTargets, SEED_TARGET_MAX, SEED_TARGET_MIN } from '../src/server/planner.js';

type Cand = { username: string | null; participants: number | null; recommended: boolean; reason: string };

const cand = (username: string, participants: number, recommended = false): Cand => ({
  username,
  participants,
  recommended,
  reason: '',
});

const count = (list: Cand[]) => list.filter((c) => c.recommended).length;

describe('applySeedTargets', () => {
  it('keeps a healthy set of picks untouched', () => {
    const list = [cand('a', 10, true), cand('b', 9, true), cand('c', 8, true), cand('d', 7, true), cand('e', 6)];
    const reasons = new Map(list.map((c) => [c.username!, { recommended: c.recommended, reason: '' }]));
    applySeedTargets(list, reasons);
    expect(count(list)).toBe(4);
    expect(list.filter((c) => c.recommended).map((c) => c.username)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('tops up a single pick to the minimum, largest first', () => {
    // Regression: a live run recommended exactly one channel, so "Suggest" selected one seed.
    const list = [cand('pick', 100, true), cand('big', 90), cand('mid', 50), cand('small', 10), cand('tiny', 5)];
    const reasons = new Map([['pick', { recommended: true, reason: 'hub' }]]);
    applySeedTargets(list, reasons);
    expect(count(list)).toBe(SEED_TARGET_MIN);
    expect(list.filter((c) => c.recommended).map((c) => c.username)).toEqual(['pick', 'big', 'mid', 'small']);
    expect(list.find((c) => c.username === 'big')!.reason).toMatch(/largest channels/);
  });

  it('never promotes a channel the model explicitly rejected', () => {
    const list = [cand('pick', 100, true), cand('rejected', 90), cand('unranked', 50), cand('unranked2', 40)];
    const reasons = new Map([
      ['pick', { recommended: true, reason: 'hub' }],
      ['rejected', { recommended: false, reason: 'off-topic' }],
    ]);
    applySeedTargets(list, reasons);
    expect(list.find((c) => c.username === 'rejected')!.recommended).toBe(false);
    expect(count(list)).toBe(3); // only two unranked candidates exist
  });

  it('caps an over-eager model at seven picks', () => {
    const list = Array.from({ length: 12 }, (_, i) => cand(`c${i}`, 100 - i, true));
    const reasons = new Map(list.map((c) => [c.username!, { recommended: true, reason: 'hub' }]));
    applySeedTargets(list, reasons);
    expect(count(list)).toBe(SEED_TARGET_MAX);
  });

  it('recommends everything when the list is smaller than the minimum', () => {
    const list = [cand('a', 10), cand('b', 9)];
    applySeedTargets(list, new Map());
    expect(count(list)).toBe(2);
  });
});
