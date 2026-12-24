// The rules of the prefilter that a selection can change. The numbers that are written into the code,
// such as the size of the duplicate hash, are part of a selection's snapshot but not of the form.

import { z } from 'zod';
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

const count = z.number().min(0).max(1_000_000);
export const ruleChanges = z
  .strictObject({
    minTextLength: count,
    dropLinkOnly: z.boolean(),
    dropForwards: z.boolean(),
    minViews: count,
    dropAdPatterns: z.boolean(),
    adPatterns: z.array(z.string().max(500)).max(200),
    nearDuplicateThreshold: z.number().min(0).max(1),
    languages: z.array(z.string().trim().max(10)).max(30),
  })
  .partial();

/**
 * The rules a request asks for: the base ones, with what it names in their place. A broken pattern
 * that the request brings is named with its line; the empty lines count, as in the form.
 */
export function parseRules(
  asked: z.infer<typeof ruleChanges> | undefined,
  base: PrefilterSettings,
): { ok: true; rules: PrefilterSettings } | { ok: false; error: string } {
  if (!asked) return { ok: true, rules: base };
  const rules: PrefilterSettings = { ...base, ...asked };
  if (asked.adPatterns) {
    rules.adPatterns = asked.adPatterns.filter((p) => p.trim() !== '');
    const unchanged = sameList(rules.adPatterns, base.adPatterns);
    const [broken] = unchanged ? [] : brokenPatterns(asked.adPatterns);
    if (broken) return { ok: false, error: `Advertising pattern on line ${broken.line} is broken: ${broken.error}` };
  }
  if (asked.languages) rules.languages = [...new Set(asked.languages.map((l) => l.toLowerCase()).filter(Boolean))];
  return { ok: true, rules };
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
