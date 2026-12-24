// The rules of the prefilter that a selection can change. The numbers that are written into the code,
// such as the size of the duplicate hash, are part of a selection's snapshot but not of the form.

import { brokenPatterns } from './adPatterns.js';

export interface PrefilterSettings {
  minTextLength: number;
  dropLinkOnly: boolean;
  dropForwards: boolean;
  minViews: number;
  dropAdPatterns: boolean;
  adPatterns: string[];
  nearDuplicateThreshold: number;
  /** Language codes whose script is allowed; all are when empty. */
  languages: string[];
}

export type RuleKey = keyof PrefilterSettings;

export const RULE_KEYS = [
  'minTextLength',
  'dropLinkOnly',
  'dropForwards',
  'minViews',
  'dropAdPatterns',
  'adPatterns',
  'nearDuplicateThreshold',
  'languages',
] as const satisfies readonly RuleKey[];

/** The config's rules, as long as nobody says otherwise. */
export const DEFAULT_RULES: PrefilterSettings = {
  minTextLength: 40,
  dropLinkOnly: true,
  dropForwards: false,
  minViews: 0,
  dropAdPatterns: true,
  adPatterns: [],
  nearDuplicateThreshold: 0.78,
  languages: [],
};

/** The rules without what says nothing: empty lines, and the case and repetition of a language code. */
export const cleanedRules = (rules: PrefilterSettings): PrefilterSettings => ({
  ...rules,
  adPatterns: rules.adPatterns.filter((p) => p.trim() !== ''),
  languages: [...new Set(rules.languages.map((l) => l.trim().toLowerCase()).filter(Boolean))],
});

const samePatterns = (a: PrefilterSettings, b: PrefilterSettings): boolean =>
  JSON.stringify(cleanedRules(a).adPatterns) === JSON.stringify(cleanedRules(b).adPatterns);

/**
 * The patterns that stand in the way of a selection. Those the source already had don't: the walk
 * skipped a broken pattern of the config, and so does a selection made from it.
 */
export const refusedPatterns = (rules: PrefilterSettings, source: PrefilterSettings): { line: number; error: string }[] =>
  samePatterns(rules, source) ? [] : brokenPatterns(rules.adPatterns);
