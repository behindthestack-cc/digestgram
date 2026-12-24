import { describe, expect, it } from 'vitest';
import { DROPPED_KINDS } from '../src/server/pipeline/jev.js';
import {
  differenceOfSettings,
  madeName,
  sameSettings,
  SWITCHABLE_KINDS,
  type SelectionSettings,
} from '../src/shared/selectionSettings.js';
import { parseSettings } from '../src/server/selections/requestedSettings.js';
import { DEFAULT_RULES } from '../src/shared/prefilterSettings.js';

/** What a selection is made with: its check, the difference to another and the words for it (#85). */

const asked = { criteria: { topicStatement: 'Rock pool news', coverage: ['tides'], filterRules: [] }, model: 'typesafe/jev-1.16', prefilter: DEFAULT_RULES };
const base: SelectionSettings = { ...asked, relevanceThreshold: 0.55, minSignal: 0.35, dropKinds: ['promotion', 'off_topic'] };

describe('what a selection is made with', () => {
  it('switches the two kinds that the walk drops', () => {
    expect([...SWITCHABLE_KINDS]).toEqual([...DROPPED_KINDS]);
  });

  it('takes the base value for what a request leaves out, and keeps the kinds in one order', () => {
    expect(parseSettings({ relevanceThreshold: 0.4 }, base)).toEqual({ ok: true, settings: { ...base, relevanceThreshold: 0.4 } });
    expect(parseSettings({ dropKinds: ['off_topic', 'promotion'] }, base)).toEqual({ ok: true, settings: base });
    expect(parseSettings(undefined, base)).toEqual({ ok: true, settings: base });
  });

  it.each([
    [{ relevanceThreshold: 1.1 }],
    [{ minSignal: -0.1 }],
    [{ relevanceThreshold: '0.4' }],
    [{ dropKinds: ['news'] }],
    [{ dropKinds: ['promotion', 'promotion'] }],
    [{ treshold: 0.4 }],
    [null],
    ['x'],
  ])('refuses %j', (body) => {
    expect(parseSettings(body, base).ok).toBe(false);
  });

  it('is the same whatever order the kinds are listed in', () => {
    expect(sameSettings(base, { ...base, dropKinds: ['off_topic', 'promotion'] })).toBe(true);
    expect(sameSettings(base, { ...base, minSignal: 0.36 })).toBe(false);
  });

  it('says what was changed, and what it was when that is known', () => {
    const to: SelectionSettings = { ...asked, relevanceThreshold: 0.4, minSignal: 0.555, dropKinds: ['off_topic'] };
    const known = { relevanceThreshold: true, minSignal: true, dropKinds: true, criteria: true, model: true, prefilter: true };
    expect(differenceOfSettings(base, to, known).map((d) => d.words)).toEqual([
      'Relevance from 0.40 (was 0.55)',
      'Signal from 0.555 (was 0.35)',
      'Promotions kept (were dropped)',
    ]);
    // A name is short: at most two parts, without what a value was.
    expect(madeName(base, to, known)).toBe('Relevance from 0.40, Signal from 0.555 and 1 more');
    // Nobody knows the old values, so none is named.
    expect(madeName(base, { ...base, relevanceThreshold: 0.4 }, { ...known, relevanceThreshold: false })).toBe('Relevance from 0.40');
    expect(madeName(base, base, known)).toBe('Same settings as before');
    expect(madeName({ ...base, dropKinds: [] }, base, known)).toBe('Promotions dropped, Off-topic posts dropped');
  });

  it('takes criteria part by part, drops blank lines, and refuses an empty topic', () => {
    expect(parseSettings({ criteria: { coverage: [' moult ', ''] } }, base)).toEqual({
      ok: true,
      settings: { ...base, criteria: { ...base.criteria, coverage: ['moult'] } },
    });
    expect(parseSettings({ criteria: { topicStatement: '  ' } }, base).ok).toBe(false);
    expect(parseSettings({ model: '' }, base).ok).toBe(false);
  });

  it('names the parts of the criteria that changed, and the model', () => {
    const known = { relevanceThreshold: true, minSignal: true, dropKinds: true, criteria: true, model: true, prefilter: true };
    const to = { ...base, model: 'typesafe/jev-2', criteria: { ...base.criteria, topicStatement: 'Ferries', filterRules: ['no jokes'] } };
    expect(madeName(base, to, known)).toBe('Ferries, Other filter rules and 1 more');
  });

  it('names a new topic by how it starts, cut at a word, so that two such selections differ (#93)', () => {
    const known = { relevanceThreshold: true, minSignal: true, dropKinds: true, criteria: true, model: true, prefilter: true };
    const topic = (topicStatement: string) => madeName(base, { ...base, criteria: { ...base.criteria, topicStatement } }, known);
    expect(topic('Ferries that stop running in winter and the islands that depend on them')).toBe('Ferries that stop running in winter and the…');
    expect(topic('Lighthouses')).toBe('Lighthouses');
    // A topic is often a sentence: its full stop would stand before the comma of the next part.
    expect(topic('Only the harbour and its works.')).toBe('Only the harbour and its works');
    expect(topic('x'.repeat(80))).toBe(`${'x'.repeat(50)}…`);
  });

  it('names what differs when a new topic starts as the old one did (#93)', () => {
    const known = { relevanceThreshold: true, minSignal: true, dropKinds: true, criteria: true, model: true, prefilter: true };
    const old = 'Ferries that stop running in winter and the islands that depend on them';
    const of = (topicStatement: string) => ({ ...base, criteria: { ...base.criteria, topicStatement } });
    expect(madeName(of(old), of(old.replace('depend on', 'can do without')), known)).toBe('…can do without them');
    expect(madeName(of(old), of(`${old}, and their harbours`), known)).toBe('…them, and their harbours');
    expect(madeName(of(old), of(old.replace(' depend on them', '')), known)).toBe('…that stop running in winter and the islands that');
  });

  it('says other coverage, a model without its maker, and what the prefilter now does (#93)', () => {
    const known = { relevanceThreshold: true, minSignal: true, dropKinds: true, criteria: true, model: true, prefilter: true };
    expect(madeName(base, { ...base, criteria: { ...base.criteria, coverage: ['moult'] } }, known)).toBe('Other coverage');
    expect(madeName(base, { ...base, model: 'typesafe/jev-1.16x' }, known)).toBe('Model jev-1.16x');
    expect(madeName(base, { ...base, prefilter: { ...base.prefilter, minTextLength: 40 + 1 } }, known)).toBe('Prefilter: 41 letters and digits');
    expect(madeName(base, { ...base, prefilter: { ...base.prefilter, minViews: 200 } }, known)).toBe('Prefilter: 200 views');
  });
});
