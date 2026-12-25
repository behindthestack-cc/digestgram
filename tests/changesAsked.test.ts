/** Whether two selections asked the same, differently, or nobody knows (#165). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NotGrouped } from '../src/client/changes/SelectionsSection.js';
import { askedOf, askedWordsOf } from '../src/shared/changes.js';
import { rec, snapshotAbout } from './helpers/combineWorld.js';
import type { SelectionSnapshot } from '../src/server/snapshot.js';

const unknown = { origin: 'unknown' as const };
/** A selection whose whole question was recorded. */
const whole = (topic = 'harbour life') => {
  const s = snapshotAbout(topic);
  return { ...s, wording: rec(1), jev: { ...s.jev, askKind: rec(false), maxCharsPerPost: rec(4000) } } as unknown as SelectionSnapshot;
};
const without = (s: SelectionSnapshot) => ({ ...s, wording: unknown });

describe('what two selections asked', () => {
  it('is the same where all of the question was recorded and equals', () => {
    expect(askedOf(whole(), whole())).toBe('same');
  });
  it('is not known where one or both didn’t record it and nothing recorded differs', () => {
    expect(askedOf(without(whole()), whole())).toBe('unknown');
    expect(askedOf(without(whole()), without(whole()))).toBe('unknown');
    expect(askedOf(null, whole())).toBe('unknown');
    const stoodIn = { ...without(whole()), criteria: { ...whole().criteria, topicStatement: { origin: 'reconstructed' as const, reconstructed: 'another', from: 'the project' } } };
    expect(askedOf(stoodIn, whole())).toBe('unknown');
  });
  it('differs where one value recorded on both sides does, whatever else is unknown', () => {
    expect(askedOf(whole('a'), whole('b'))).toBe('differently');
    expect(askedOf(without(whole('a')), without(whole('b')))).toBe('differently');
    const off = { ...whole(), jev: { ...whole().jev, enabled: rec(false) } };
    expect(askedOf(off, whole())).toBe('differently');
  });
  it('is nothing to compare where one has no criteria of its own, or Jev was off for both', () => {
    const combined = { ...whole(), startedFrom: rec({ operation: 'both', sides: [] }) } as unknown as SelectionSnapshot;
    expect(askedOf(combined, whole('b'))).toBe('no_criteria');
    const off = { ...whole(), jev: { ...whole().jev, enabled: rec(false) } };
    expect(askedOf(off, off)).toBe('jev_off');
  });
  it('is said without claiming a difference where nobody knows of one', () => {
    expect(askedWordsOf('unknown', true)).toEqual({
      title: 'It isn’t known whether the two asked the same',
      text: 'So the app says nothing about what is new among the kept posts. What isn’t recorded is below.',
    });
    expect(askedWordsOf('unknown', false).text).not.toContain('below');
    expect(askedWordsOf('differently', true).title).toBe('The two didn’t ask the same');
    expect(askedWordsOf('no_criteria', false).text).toContain('no criteria of its own');
  });
  it('stands on the page as it is', () => {
    const page = renderToStaticMarkup(createElement(NotGrouped, { asked: 'unknown', below: true }));
    expect(page).toContain('It isn’t known whether the two asked the same');
    expect(page).not.toContain('didn’t ask');
  });
});
