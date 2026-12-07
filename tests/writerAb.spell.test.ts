import { describe, expect, it } from 'vitest';
import { loadSpellChecker } from '../scripts/writerAb/spell.js';
import { spellingErrors } from '../scripts/writerAb/metrics.js';

/** The hunspell dictionaries (dev dependencies) behind the A/B script's spelling count. */
describe('loadSpellChecker', () => {
  it('counts misspellings and glued words in English', async () => {
    const checker = await loadSpellChecker('en');
    expect(spellingErrors(['The bank raised its rate on Tuesday.'], checker!)).toBe(0);
    expect(spellingErrors(['The bank raisd its rate onTuesday.'], checker!)).toBe(2);
  });

  it('counts misspellings in Spanish', async () => {
    const checker = await loadSpellChecker('es');
    expect(spellingErrors(['El banco subió la tasa de interés.'], checker!)).toBe(0);
    expect(spellingErrors(['El banco subió la tasa de interes y laeconomía.'], checker!)).toBeGreaterThanOrEqual(1);
    expect(spellingErrors(['El banco sibió la tasa.'], checker!)).toBe(1);
  });

  it('counts misspellings in Russian', async () => {
    const checker = await loadSpellChecker('ru');
    expect(spellingErrors(['Банк повысил ставку на два пункта.'], checker!)).toBe(0);
    expect(spellingErrors(['Банк повисил ставку на два пункта.'], checker!)).toBe(1);
  });

  it('has no dictionary for other languages: not measured', async () => {
    expect(await loadSpellChecker('de')).toBeNull();
  });
});
