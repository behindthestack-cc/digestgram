// What a selection is made with: its type, its check, the difference between two of them and the
// words for that difference. Later criteria, the model and the prefilter's rules (#88, #91) join
// the type here, so that the form, the preview and the name of a selection learn of them in one place.

import { z } from 'zod';
import { cleaned } from './brief.js';
import { cleanedRules, DEFAULT_RULES, parseRules, ruleChanges, RULE_KEYS, type PrefilterSettings, type RuleKey } from './prefilterSettings.js';
import type { SelectionSnapshot, Value } from '../server/snapshot.js';
import { compareSnapshots } from './snapshotCompare.js';
import { valueOf } from './snapshotValue.js';

/** The kinds of post that a selection can drop or keep. */
export const SWITCHABLE_KINDS = ['promotion', 'off_topic'] as const;
export type SwitchableKind = (typeof SWITCHABLE_KINDS)[number];

/** What Jev is asked about each post: changing any of these asks again. */
export interface Criteria {
  topicStatement: string;
  /** Ranked, most important first. */
  coverage: string[];
  filterRules: string[];
}

export interface SelectionSettings {
  relevanceThreshold: number;
  minSignal: number;
  dropKinds: SwitchableKind[];
  criteria: Criteria;
  /** The classifier model. */
  model: string;
  /** The prefilter's rules: changing them judges every post of the collection again. */
  prefilter: PrefilterSettings;
}

export type SettingKey = keyof SelectionSettings;

/** Which values of a selection are known, so that words never say what something "was" without knowing it. */
export type KnownSettings = Record<SettingKey, boolean> & { rules?: Partial<Record<RuleKey, boolean>> };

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
  model: z.string().trim().min(1, 'Name a model.').max(200),
  prefilter: ruleChanges,
}).partial();

/** What the form calls the fields that can be left empty there. */
const FIELD_NAMES: Record<string, string> = { 'criteria.topicStatement': 'Topic', model: 'Model' };

export type ParsedSettings = { ok: true; settings: SelectionSettings } | { ok: false; error: string };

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
 * The settings as a part of a snapshot, so that the function which compares two selections compares
 * them too. Blanks at the ends and empty lines, which a form drops, are no difference.
 */
const asSnapshot = (s: SelectionSettings): Partial<SelectionSnapshot> => {
  const given = <T>(v: T): Value<T> => ({ origin: 'recorded', recorded: v });
  const rules = cleanedRules(s.prefilter);
  return {
    thresholds: { relevanceThreshold: given(s.relevanceThreshold), minSignal: given(s.minSignal) },
    dropKinds: given<string[]>(s.dropKinds),
    criteria: {
      topicStatement: given(s.criteria.topicStatement.trim()),
      coverage: given(cleaned(s.criteria.coverage)),
      filterRules: given(cleaned(s.criteria.filterRules)),
    },
    jev: { model: given(s.model) } as SelectionSnapshot['jev'],
    prefilter: Object.fromEntries(RULE_KEYS.map((k) => [k, given(rules[k])])) as SelectionSnapshot['prefilter'],
  };
};
const CRITERIA_KEYS = {
  topicStatement: 'criteria.topicStatement',
  coverage: 'criteria.coverage',
  filterRules: 'criteria.filterRules',
} as const;
const SNAPSHOT_KEYS: Record<SettingKey, string[]> = {
  relevanceThreshold: ['thresholds.relevanceThreshold'],
  minSignal: ['thresholds.minSignal'],
  dropKinds: ['dropKinds'],
  criteria: Object.values(CRITERIA_KEYS),
  model: ['jev.model'],
  prefilter: RULE_KEYS.map((k) => `prefilter.${k}`),
};

function changedKeys(from: SelectionSettings, to: SelectionSettings): Set<string> {
  const fields = compareSnapshots(asSnapshot(from), asSnapshot(to));
  return new Set(fields.filter((f) => f.status === 'different').map((f) => f.key));
}

export const sameSetting = (key: SettingKey, a: SelectionSettings, b: SelectionSettings): boolean => {
  const changed = changedKeys(a, b);
  return !SNAPSHOT_KEYS[key].some((k) => changed.has(k));
};

export const sameRule = (key: RuleKey, a: PrefilterSettings, b: PrefilterSettings): boolean => {
  const of = (rules: PrefilterSettings) =>
    ({ prefilter: { [key]: { origin: 'recorded', recorded: cleanedRules(rules)[key] } } }) as unknown as Partial<SelectionSnapshot>;
  return compareSnapshots(of(a), of(b)).every((f) => f.status !== 'different');
};

export const sameSettings = (a: SelectionSettings, b: SelectionSettings): boolean => changedKeys(a, b).size === 0;

/** Whether the two ask Jev different things, so that stored answers of one don't answer the other. */
export const sameQuestion = (a: SelectionSettings, b: SelectionSettings): boolean =>
  sameSetting('criteria', a, b) && sameSetting('model', a, b);

/** Where a value of a selection's snapshot comes from. */
export type SettingOrigin = Value<unknown>['origin'];
export type SettingOrigins = Record<SettingKey, SettingOrigin>;

export interface SnapshotSettings {
  settings: SelectionSettings;
  origins: SettingOrigins;
  ruleOrigins: Record<RuleKey, SettingOrigin>;
  known: KnownSettings;
}

/**
 * What a selection was made with, as far as its snapshot says. A value that nobody knows is taken
 * from `defaults` (the config's thresholds and model, the project's brief, both kinds dropped) and
 * marked as not known, so that no page or name presents it as the selection's.
 */
export function settingsOfSnapshot(
  snapshot: SelectionSnapshot | null,
  defaults: Pick<SelectionSettings, 'relevanceThreshold' | 'minSignal'> & Partial<Pick<SelectionSettings, 'criteria' | 'model' | 'prefilter'>>,
): SnapshotSettings {
  const { relevanceThreshold, minSignal } = snapshot?.thresholds ?? {};
  const kinds = valueOf(snapshot?.dropKinds);
  const { topicStatement, coverage, filterRules } = snapshot?.criteria ?? {};
  const parts = [topicStatement, coverage, filterRules].map((v) => v?.origin ?? 'unknown');
  const ruleOrigins = Object.fromEntries(RULE_KEYS.map((k) => [k, snapshot?.prefilter?.[k].origin ?? 'unknown'])) as Record<RuleKey, SettingOrigin>;
  const rulesBase = defaults.prefilter ?? DEFAULT_RULES;
  const prefilter = Object.fromEntries(
    RULE_KEYS.map((k) => [k, valueOf<unknown>(snapshot?.prefilter?.[k] as Value<unknown> | undefined) ?? rulesBase[k]]),
  ) as unknown as PrefilterSettings;
  const weakest = (all: SettingOrigin[]): SettingOrigin =>
    all.includes('unknown') ? 'unknown' : all.includes('reconstructed') ? 'reconstructed' : 'recorded';
  const origins: SettingOrigins = {
    relevanceThreshold: relevanceThreshold?.origin ?? 'unknown',
    minSignal: minSignal?.origin ?? 'unknown',
    dropKinds: snapshot?.dropKinds.origin ?? 'unknown',
    // The weakest of the three parts.
    criteria: weakest(parts),
    model: snapshot?.jev.model.origin ?? 'unknown',
    prefilter: weakest(Object.values(ruleOrigins)),
  };
  return {
    settings: {
      relevanceThreshold: valueOf(relevanceThreshold) ?? defaults.relevanceThreshold,
      minSignal: valueOf(minSignal) ?? defaults.minSignal,
      dropKinds: SWITCHABLE_KINDS.filter((k) => !kinds || kinds.includes(k)),
      criteria: {
        topicStatement: valueOf(topicStatement) ?? defaults.criteria?.topicStatement ?? '',
        coverage: valueOf(coverage) ?? defaults.criteria?.coverage ?? [],
        filterRules: valueOf(filterRules) ?? defaults.criteria?.filterRules ?? [],
      },
      model: valueOf(snapshot?.jev.model) ?? defaults.model ?? '',
      prefilter,
    },
    origins,
    ruleOrigins,
    known: {
      relevanceThreshold: origins.relevanceThreshold !== 'unknown',
      minSignal: origins.minSignal !== 'unknown',
      dropKinds: origins.dropKinds !== 'unknown',
      criteria: origins.criteria !== 'unknown',
      model: origins.model !== 'unknown',
      prefilter: origins.prefilter !== 'unknown',
      rules: Object.fromEntries(RULE_KEYS.map((k) => [k, ruleOrigins[k] !== 'unknown'])),
    },
  };
}

/** At least two decimals, and all of them when there are more. */
export const thresholdWords = (n: number): string => (Number(n.toFixed(2)) === n ? n.toFixed(2) : String(n));

export const KIND_WORDS: Record<SwitchableKind, string> = { promotion: 'Promotions', off_topic: 'Off-topic posts' };
const NUMBER_WORDS = { relevanceThreshold: 'Relevance', minSignal: 'Signal' } as const;

export interface SettingDifference {
  key: SettingKey;
  words: string;
  /** The same as a part of a selection's name: short, and without what it was. */
  short: string;
}

const CRITERIA_WORDS = { topicStatement: 'Topic', coverage: 'Coverage', filterRules: 'Filter rules' } as const;

export function differenceOfSettings(from: SelectionSettings, to: SelectionSettings, known: KnownSettings): SettingDifference[] {
  const differences: SettingDifference[] = [];
  const changed = changedKeys(from, to);
  for (const part of ['topicStatement', 'coverage', 'filterRules'] as const) {
    if (!changed.has(CRITERIA_KEYS[part])) continue;
    const short = part === 'topicStatement' ? topicName(from.criteria.topicStatement, to.criteria.topicStatement) : `Other ${CRITERIA_WORDS[part].toLowerCase()}`;
    differences.push({ key: 'criteria', words: `${CRITERIA_WORDS[part]} changed`, short });
  }
  if (from.model !== to.model) {
    const was = known.model ? ` (was ${from.model})` : '';
    differences.push({ key: 'model', words: `Model ${to.model}${was}`, short: `Model ${to.model.split('/').at(-1)}` });
  }
  for (const key of ['relevanceThreshold', 'minSignal'] as const) {
    if (sameSetting(key, from, to)) continue;
    const was = known[key] ? ` (was ${thresholdWords(from[key])})` : '';
    const short = `${NUMBER_WORDS[key]} from ${thresholdWords(to[key])}`;
    differences.push({ key, words: `${short}${was}`, short });
  }
  for (const kind of SWITCHABLE_KINDS) {
    const dropped = to.dropKinds.includes(kind);
    if (dropped === from.dropKinds.includes(kind)) continue;
    const was = known.dropKinds ? ` (were ${dropped ? 'kept' : 'dropped'})` : '';
    const short = `${KIND_WORDS[kind]} ${dropped ? 'dropped' : 'kept'}`;
    differences.push({ key: 'dropKinds', words: `${short}${was}`, short });
  }
  return [...differences, ...differenceOfRules(from.prefilter, to.prefilter, known.rules ?? {})];
}

/** How much of a new topic a name holds, about. */
const TOPIC_IN_NAME = 50;

/** The start of a topic, cut at a word. */
function startOf(topic: string): string {
  const whole = topic.replace(/\s+/g, ' ').trim();
  if (whole.length <= TOPIC_IN_NAME) return whole.replace(/[\s,;:.]+$/, '');
  const cut = whole.slice(0, TOPIC_IN_NAME + 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > 0 ? cut.slice(0, at) : whole.slice(0, TOPIC_IN_NAME)).replace(/[\s,;:.]+$/, '')}…`;
}

/** What a new topic is called: its start, or, where the old one starts the same, the part from the first other word on. */
function topicName(old: string, topic: string): string {
  const start = startOf(topic);
  if (start !== startOf(old) || !start.endsWith('…')) return start;
  const [before, now] = [old, topic].map((t) => t.trim().split(/\s+/)) as [string[], string[]];
  const at = now.findIndex((word, i) => word !== before[i]);
  if (at >= 0) return `…${startOf(now.slice(at).join(' '))}`;
  // Only the end of the old one was cut off.
  return `…${now.join(' ').slice(-TOPIC_IN_NAME).replace(/^\S*\s/, '')}`;
}

/** What a changed rule of the prefilter now does, in a few words. */
function ruleName(key: RuleKey, r: PrefilterSettings): string {
  return {
    minTextLength: `${r.minTextLength} characters`,
    dropLinkOnly: `link-only posts ${r.dropLinkOnly ? 'dropped' : 'kept'}`,
    dropForwards: `forwards ${r.dropForwards ? 'dropped' : 'kept'}`,
    minViews: `${r.minViews} views`,
    dropAdPatterns: `adverts ${r.dropAdPatterns ? 'dropped' : 'kept'}`,
    adPatterns: 'other advert patterns',
    nearDuplicateThreshold: `duplicates from ${r.nearDuplicateThreshold}`,
    languages: r.languages.join(', ') || 'all languages',
  }[key];
}

const RULE_WORDS: Record<RuleKey, string> = {
  minTextLength: 'Shortest text kept',
  dropLinkOnly: 'Posts that are only a link',
  dropForwards: 'Forwards',
  minViews: 'Fewest views',
  dropAdPatterns: 'Adverts',
  adPatterns: 'Advert patterns',
  nearDuplicateThreshold: 'Near-duplicates from',
  languages: 'Languages',
};

function differenceOfRules(
  from: PrefilterSettings,
  to: PrefilterSettings,
  known: Partial<Record<RuleKey, boolean>>,
): SettingDifference[] {
  return RULE_KEYS.filter((key) => !sameRule(key, from, to)).map((key) => {
    const words = (rules: PrefilterSettings): string => {
      if (key === 'dropLinkOnly' || key === 'dropForwards' || key === 'dropAdPatterns') return rules[key] ? 'dropped' : 'kept';
      if (key === 'languages') return rules.languages.join(', ') || 'all';
      if (key === 'adPatterns') return 'changed';
      return String(rules[key]);
    };
    const was = known[key] && key !== 'adPatterns' ? ` (was ${words(from)})` : '';
    return { key: 'prefilter' as const, words: `${RULE_WORDS[key]} ${words(to)}${was}`, short: `Prefilter: ${ruleName(key, to)}` };
  });
}

/** The name of a selection that was given none, from what was changed. */
export function madeName(from: SelectionSettings, to: SelectionSettings, known: KnownSettings): string {
  const parts = differenceOfSettings(from, to, known).map((d) => d.short);
  if (parts.length === 0) return 'Same settings as before';
  const rest = parts.length - 2;
  return parts.slice(0, 2).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
}
