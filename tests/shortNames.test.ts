import { describe, expect, it } from 'vitest';
import type { Combination } from '../src/shared/combine.js';
import { MAX_SHORT_NAME } from '../src/shared/merge.js';
import { shortCombination, shortNamesProblem, suggestedShortNames } from '../src/shared/shortNames.js';

/** The short names a merge or a combination starts with (#165): whole words, which read by themselves. */

const suggested = (...names: string[]) => {
  const made = suggestedShortNames(names);
  // Whatever is suggested can be used as it is.
  expect(shortNamesProblem(made)).toBeNull();
  return made;
};

describe('a suggested short name', () => {
  it('is the name where it is short enough', () => {
    expect(suggested('Ferry line', 'x'.repeat(MAX_SHORT_NAME))).toEqual(['Ferry line', 'x'.repeat(MAX_SHORT_NAME)]);
  });

  it('ends after a whole word, with a sign that there was more', () => {
    expect(suggested('From findings: What do people expect the ferry to change?')).toEqual(['From findings: What do people expect…']);
    expect(suggested('Merged: Northern harbour + Southern ha + Western shore')).toEqual(['Merged: Northern harbour + Southern ha…']);
    expect(suggested('شورای بندر درباره اسکله قدیمی و کشتی‌های تازه گفت')).toEqual(['شورای بندر درباره اسکله قدیمی و کشتی‌های…']);
  });

  it('leaves no quotation mark and no bracket open', () => {
    expect(suggested('In “The harbour council of the northern town” or “Ships”')).toEqual(['In “The harbour council of the…”']);
    expect(suggested('Selection of «Новости северной гавани и порта» за март')).toEqual(['Selection of «Новости северной гавани…»']);
    expect(suggested('Kept posts of the ferry (the harbour council of the north)')).toEqual(['Kept posts of the ferry (the harbour…)']);
    expect(suggested('Everything the harbour council said on “Ships and cranes”')).toEqual(['Everything the harbour council said on…']);
  });

  it('is cut inside a word only where there is no other way', () => {
    expect(suggested('x'.repeat(60))).toEqual([`${'x'.repeat(MAX_SHORT_NAME - 1)}…`]);
    expect(suggested(`A ${'x'.repeat(60)}`)).toEqual([`A ${'x'.repeat(MAX_SHORT_NAME - 3)}…`]);
  });

  it('differs from the others also where the names differ only behind the cut', () => {
    const [a, b] = suggested('What the harbour council said about ships in March', 'What the harbour council said about ships in April');
    expect(a).toBe('What the harbour council said about…');
    expect(b).toBe('What the harbour council said about… 2');
  });
});

describe('the short name of a selection that was combined', () => {
  const of = (operation: Combination['operation'], a: string, b: string) => ({ operation, sides: [{ shortName: a }, { shortName: b }] }) as unknown as Combination;

  it('says how the two were combined, by their short names', () => {
    expect(shortCombination(of('either', 'North', 'South'))).toBe('North or South');
    expect(shortCombination(of('both', 'North', 'South'))).toBe('North and South');
    expect(shortCombination(of('first_not_second', 'North', 'South'))).toBe('North, not South');
    expect(shortCombination(of('only_second', 'North', 'South'))).toBe('South, not North');
    expect(shortCombination(of('neither', 'North', 'South'))).toBe('neither North nor South');
    expect(shortCombination(of('no_answer', 'North', 'South'))).toBe('no answer in North or South');
  });

  it('has a part of both where they are long, and gives the room that one doesn’t need to the other', () => {
    expect(shortCombination(of('either', 'The harbour council of the north', 'Ships and cranes of the southern port'))).toBe('The harbour… or Ships and cranes…');
    expect(shortCombination(of('either', 'The harbour council of the north', 'Fuel'))).toBe('The harbour council of the north or Fuel');
  });
});
