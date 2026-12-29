// The check of what a request asks a new selection to be made with. It is apart from the settings
// themselves, which the pages use too, so that they don't load the checking library.

import { namesOpenRouter, TYPED_REFUSED } from '../../shared/subscription.js';
import { z } from 'zod';
import { cleaned } from '../../shared/brief.js';
import { cleanedRules, refusedPatterns, type PrefilterSettings } from '../../shared/prefilterSettings.js';
import { sameSetting, SWITCHABLE_KINDS, type SelectionSettings, type SwitchableKind } from '../../shared/selectionSettings.js';

const count = z.number().min(0).max(1_000_000);
const ruleChanges = z
  .strictObject({
    minTextLength: count,
    dropLinkOnly: z.boolean(),
    dropForwards: z.boolean(),
    minViews: count,
    dropAdPatterns: z.boolean(),
    adPatterns: z.array(z.string()),
    nearDuplicateThreshold: z.number().min(0).max(1),
    languages: z.array(z.string()),
  })
  .partial();

const inOneOrder = (kinds: readonly SwitchableKind[]): SwitchableKind[] => SWITCHABLE_KINDS.filter((k) => kinds.includes(k));

const limit = z.number().min(0).max(1);
/** The items trimmed, blanks dropped, as the brief saves them. */
const lines = z.array(z.string().max(2000)).max(50).transform(cleaned);
const criteria = z
  .strictObject({ topicStatement: z.string().trim().min(1, 'Say what the posts should be about.').max(4000), coverage: lines, filterRules: lines })
  .partial();
const changes = z.strictObject({
  relevanceThreshold: limit,
  minSignal: limit,
  dropKinds: z.array(z.enum(SWITCHABLE_KINDS)).refine((kinds) => new Set(kinds).size === kinds.length, 'A kind is listed twice.'),
  criteria,
  model: z.string().trim().min(1, 'Name a model.').max(200).refine(namesOpenRouter, TYPED_REFUSED),
  prefilter: ruleChanges,
}).partial();

/** What the form calls the fields that can be left empty there. */
const FIELD_NAMES: Record<string, string> = { 'criteria.topicStatement': 'Topic', model: 'Model' };

type ParsedSettings = { ok: true; settings: SelectionSettings } | { ok: false; error: string };

/** The settings a request asks for: the base ones, with what it names in their place. */
export function parseSettings(input: unknown, base: SelectionSettings): ParsedSettings {
  const parsed = changes.safeParse(input === undefined ? {} : input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const at = issue.path.join('.');
    return { ok: false, error: `${FIELD_NAMES[at] ?? (at || 'The settings')}: ${issue.message}` };
  }
  const { dropKinds, criteria: asked, prefilter, ...rest } = parsed.data;
  const rules = parseRules(prefilter, base.prefilter);
  if (!rules.ok) return rules;
  const settings = {
    ...base,
    ...rest,
    criteria: { ...base.criteria, ...asked },
    dropKinds: inOneOrder(dropKinds ?? base.dropKinds),
    prefilter: rules.rules,
  };
  // What only lost its blanks stays as Jev was sent it: other blanks would make it another question.
  if (sameSetting('criteria', base, settings)) settings.criteria = base.criteria;
  if (sameSetting('prefilter', base, settings)) settings.prefilter = base.prefilter;
  return { ok: true, settings };
}

/**
 * The rules a request asks for: the base ones, with what it names in their place. A broken pattern
 * is named with its line; the empty lines count, as in the form.
 */
function parseRules(
  asked: z.infer<typeof ruleChanges> | undefined,
  base: PrefilterSettings,
): { ok: true; rules: PrefilterSettings } | { ok: false; error: string } {
  const rules: PrefilterSettings = { ...base, ...asked };
  const [broken] = refusedPatterns(rules, base);
  if (broken) return { ok: false, error: `Advert pattern on line ${broken.line} is broken: ${broken.error}` };
  return { ok: true, rules: cleanedRules(rules) };
}
