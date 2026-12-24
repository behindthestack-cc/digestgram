import { describe, expect, it } from 'vitest';
import { compareSnapshots } from '../src/shared/snapshotCompare.js';
import { recorded, reconstructed, selectionV2, unknown, type SelectionSnapshot } from '../src/server/snapshot.js';

/** What differs between two selections' snapshots (#87). The form for a new selection uses it too. */

const base: SelectionSnapshot = selectionV2.parse({
  version: 2,
  criteria: { topicStatement: recorded('Rock pools'), coverage: recorded(['Crabs']), filterRules: recorded(['Drop boats', 'Drop weather']) },
  thresholds: { relevanceThreshold: recorded(0.55), minSignal: recorded(0.35) },
  prefilter: {
    minTextLength: recorded(40), minViews: recorded(0), dropForwards: recorded(false), dropLinkOnly: recorded(true),
    dropAdPatterns: recorded(true), adPatterns: recorded(['buy now', 'giveaway']), nearDuplicateThreshold: recorded(3),
    languages: recorded(['en', 'ru']), linkOnlyMinLetters: recorded(10), scriptMinLetters: recorded(20), scriptMinShare: recorded(0.5),
    simhashBits: recorded(64), shingles: recorded([{ minWords: 0, size: 2 }]), languageScripts: recorded({ en: 'latin', ru: 'cyrillic' }),
  },
  jev: {
    enabled: recorded(true), model: recorded('typesafe/jev-1.16'), maxCharsPerPost: recorded(2000),
    maxPostsPerRequest: recorded(10), maxCharsPerRequest: recorded(8000), askKind: recorded(true),
  },
  wording: recorded(1),
  dropKinds: recorded(['promotion', 'off_topic']),
  startedFrom: recorded(null),
});

const changed = (patch: (s: SelectionSnapshot) => void): SelectionSnapshot => {
  const copy = structuredClone(base);
  patch(copy);
  return copy;
};
const ofStatus = (a: SelectionSnapshot | null, b: SelectionSnapshot | null, status: string) =>
  compareSnapshots(a, b)
    .filter((f) => f.status === status)
    .map((f) => f.key);

describe('comparing two snapshots', () => {
  it('covers every value of a snapshot, and finds equal ones the same', () => {
    const groups = ['criteria', 'thresholds', 'prefilter', 'jev'] as const;
    const all = [...groups.flatMap((g) => Object.keys(selectionV2.shape[g].shape).map((k) => `${g}.${k}`)), 'wording', 'dropKinds'];
    expect(compareSnapshots(base, structuredClone(base)).map((f) => f.key).sort()).toEqual(all.sort());
    expect(ofStatus(base, structuredClone(base), 'same')).toHaveLength(all.length);
  });

  it('names each thing that differs: criteria, thresholds, kinds, rules, model and wording', () => {
    const other = changed((s) => {
      s.criteria.filterRules = recorded(['Drop boats']);
      s.thresholds.relevanceThreshold = recorded(0.4);
      s.dropKinds = recorded(['promotion']);
      s.prefilter.minTextLength = recorded(10);
      s.jev.model = recorded('typesafe/jev-1.14');
      s.wording = recorded(2);
    });
    expect(ofStatus(base, other, 'different').sort()).toEqual(
      ['criteria.filterRules', 'dropKinds', 'jev.model', 'prefilter.minTextLength', 'thresholds.relevanceThreshold', 'wording'],
    );
  });

  it('takes languages, scripts, advert patterns and dropped kinds as sets, and the order of the criteria as meant', () => {
    const reordered = changed((s) => {
      s.prefilter.languages = recorded(['ru', 'en']);
      s.prefilter.languageScripts = recorded({ ru: 'cyrillic', en: 'latin' });
      s.prefilter.adPatterns = recorded(['giveaway', 'buy now']);
      s.dropKinds = recorded(['off_topic', 'promotion']);
      s.criteria.filterRules = recorded(['Drop weather', 'Drop boats']);
    });
    expect(ofStatus(base, reordered, 'different')).toEqual(['criteria.filterRules']);
  });

  it('calls an unknown value neither the same nor different, and keeps a reconstructed one', () => {
    const old = changed((s) => {
      s.thresholds.minSignal = unknown;
      s.jev.model = reconstructed('typesafe/jev-1.16', 'the run');
    });
    expect(ofStatus(old, base, 'unknown')).toEqual(['thresholds.minSignal']);
    expect(ofStatus(old, old, 'unknown')).toEqual(['thresholds.minSignal']);
    const model = compareSnapshots(old, base).find((f) => f.key === 'jev.model')!;
    expect(model.status).toBe('same');
    expect(model.first.origin).toBe('reconstructed');
  });

  it('leaves out which selection one was made from, which is nothing it asked', () => {
    const copy = changed((s) => {
      s.startedFrom = recorded('sel_1');
    });
    expect(compareSnapshots(base, copy).map((f) => f.key)).not.toContain('startedFrom');
    expect(ofStatus(base, copy, 'different')).toEqual([]);
  });

  it('knows nothing about a selection without a snapshot', () => {
    expect(compareSnapshots(null, base).every((f) => f.status === 'unknown' && f.first.origin === 'unknown')).toBe(true);
    expect(compareSnapshots(null, base).length).toBeGreaterThan(20);
    expect(compareSnapshots(null, null)).toEqual([]);
  });
});
