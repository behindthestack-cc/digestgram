import { describe, expect, it } from 'vitest';
import { loadSpellChecker } from '../scripts/writerAb/spell.js';
import { spellingErrors } from '../scripts/writerAb/metrics.js';

/** The hunspell dictionaries (dev dependencies) behind the A/B script's spelling count. */
// Loading the Russian dictionary alone takes 3 to 4 seconds, too close to the default 5 on a busy machine.
describe('loadSpellChecker', { timeout: 60_000 }, () => {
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

  it('does not count correct hyphenated words as errors (ru, es, en)', async () => {
    const ru = await loadSpellChecker('ru');
    expect(spellingErrors(['Банк по-прежнему держит ставку из-за инфляции, сообщил пресс-секретарь.'], ru!)).toBe(0);
    expect(spellingErrors(['Банк по-прежнему держит ставку из-зa инфляции.'], ru!)).toBeGreaterThanOrEqual(1);
    const es = await loadSpellChecker('es');
    expect(spellingErrors(['El plan es económico-social y claro.'], es!)).toBe(0);
    const en = await loadSpellChecker('en');
    expect(spellingErrors(['The long-term plan, a so-called reset, was well-known.'], en!)).toBe(0);
    expect(spellingErrors(['The lng-term plan.'], en!)).toBe(1);
  });

  it('has no dictionary for other languages: not measured', async () => {
    expect(await loadSpellChecker('de')).toBeNull();
  });
});
