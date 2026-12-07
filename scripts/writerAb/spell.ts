import type { SpellChecker } from './metrics.js';

/**
 * Hunspell checkers for the A/B script's spelling count: es, en and ru, from dev-dependency
 * dictionaries. Other languages have none and are reported as not measured.
 */

const DICTIONARIES: Record<string, () => Promise<{ default: { aff: Uint8Array; dic: Uint8Array } }>> = {
  en: () => import('dictionary-en'),
  es: () => import('dictionary-es'),
  ru: () => import('dictionary-ru'),
};

export async function loadSpellChecker(language: string): Promise<SpellChecker | null> {
  const load = DICTIONARIES[language];
  if (!load) return null;
  const [{ default: nspell }, { default: dictionary }] = await Promise.all([import('nspell'), load()]);
  return nspell(dictionary.aff, dictionary.dic);
}
