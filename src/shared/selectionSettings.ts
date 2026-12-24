// What a selection is made with: its type, its check, the difference between two of them and the
// words for that difference. Later criteria, the model and the prefilter's rules (#88, #91) join
// the type here, so that the form, the preview and the name of a selection learn of them in one place.

import { z } from 'zod';
import type { SelectionSnapshot, Value } from '../server/snapshot.js';
import { compareSnapshots } from './snapshotCompare.js';
import { valueOf } from './snapshotValue.js';

/** The kinds of post that a selection can drop or keep. */
export const SWITCHABLE_KINDS = ['promotion', 'off_topic'] as const;
export type SwitchableKind = (typeof SWITCHABLE_KINDS)[number];

export interface SelectionSettings {
  relevanceThreshold: number;
  minSignal: number;
  dropKinds: SwitchableKind[];
}

export type SettingKey = keyof SelectionSettings;

/** Which values of a selection are known, so that words never say what something "was" without knowing it. */
export type KnownSettings = Record<SettingKey, boolean>;

const inOneOrder = (kinds: readonly SwitchableKind[]): SwitchableKind[] => SWITCHABLE_KINDS.filter((k) => kinds.includes(k));

const limit = z.number().min(0).max(1);
const changes = z.strictObject({
  relevanceThreshold: limit,
  minSignal: limit,
  dropKinds: z.array(z.enum(SWITCHABLE_KINDS)).refine((kinds) => new Set(kinds).size === kinds.length, 'A kind is listed twice.'),
}).partial();

export type ParsedSettings = { ok: true; settings: SelectionSettings } | { ok: false; error: string };

/** The settings a request asks for: the base ones, with what it names in their place. */
export function parseSettings(input: unknown, base: SelectionSettings): ParsedSettings {
  const parsed = changes.safeParse(input === undefined ? {} : input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    return { ok: false, error: `${issue.path.join('.') || 'The settings'}: ${issue.message}` };
  }
  const { dropKinds, ...rest } = parsed.data;
  return { ok: true, settings: { ...base, ...rest, dropKinds: inOneOrder(dropKinds ?? base.dropKinds) } };
}

/** The settings as a part of a snapshot, so that the function which compares two selections compares them too. */
const asSnapshot = (s: SelectionSettings): Partial<SelectionSnapshot> => {
  const given = <T>(v: T): Value<T> => ({ origin: 'recorded', recorded: v });
  return { thresholds: { relevanceThreshold: given(s.relevanceThreshold), minSignal: given(s.minSignal) }, dropKinds: given<string[]>(s.dropKinds) };
};
const SNAPSHOT_KEYS: Record<SettingKey, string> = {
  relevanceThreshold: 'thresholds.relevanceThreshold',
  minSignal: 'thresholds.minSignal',
  dropKinds: 'dropKinds',
};

function changedKeys(from: SelectionSettings, to: SelectionSettings): Set<string> {
  const fields = compareSnapshots(asSnapshot(from), asSnapshot(to));
  return new Set(fields.filter((f) => f.status === 'different').map((f) => f.key));
}

export const sameSetting = (key: SettingKey, a: SelectionSettings, b: SelectionSettings): boolean => !changedKeys(a, b).has(SNAPSHOT_KEYS[key]);

export const sameSettings = (a: SelectionSettings, b: SelectionSettings): boolean => changedKeys(a, b).size === 0;

/** Where a value of a selection's snapshot comes from. */
export type SettingOrigin = Value<unknown>['origin'];
export type SettingOrigins = Record<SettingKey, SettingOrigin>;

export interface SnapshotSettings {
  settings: SelectionSettings;
  origins: SettingOrigins;
  known: KnownSettings;
}

/**
 * What a selection was made with, as far as its snapshot says. A value that nobody knows is taken
 * from `defaults` (the config's thresholds, both kinds dropped) and marked as not known, so that no
 * page or name presents it as the selection's.
 */
export function settingsOfSnapshot(
  snapshot: SelectionSnapshot | null,
  defaults: Pick<SelectionSettings, 'relevanceThreshold' | 'minSignal'>,
): SnapshotSettings {
  const { relevanceThreshold, minSignal } = snapshot?.thresholds ?? {};
  const kinds = valueOf(snapshot?.dropKinds);
  const origins: SettingOrigins = {
    relevanceThreshold: relevanceThreshold?.origin ?? 'unknown',
    minSignal: minSignal?.origin ?? 'unknown',
    dropKinds: snapshot?.dropKinds.origin ?? 'unknown',
  };
  return {
    settings: {
      relevanceThreshold: valueOf(relevanceThreshold) ?? defaults.relevanceThreshold,
      minSignal: valueOf(minSignal) ?? defaults.minSignal,
      dropKinds: SWITCHABLE_KINDS.filter((k) => !kinds || kinds.includes(k)),
    },
    origins,
    known: {
      relevanceThreshold: origins.relevanceThreshold !== 'unknown',
      minSignal: origins.minSignal !== 'unknown',
      dropKinds: origins.dropKinds !== 'unknown',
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
}

export function differenceOfSettings(from: SelectionSettings, to: SelectionSettings, known: KnownSettings): SettingDifference[] {
  const differences: SettingDifference[] = [];
  for (const key of ['relevanceThreshold', 'minSignal'] as const) {
    if (sameSetting(key, from, to)) continue;
    const was = known[key] ? ` (was ${thresholdWords(from[key])})` : '';
    differences.push({ key, words: `${NUMBER_WORDS[key]} from ${thresholdWords(to[key])}${was}` });
  }
  for (const kind of SWITCHABLE_KINDS) {
    const dropped = to.dropKinds.includes(kind);
    if (dropped === from.dropKinds.includes(kind)) continue;
    const was = known.dropKinds ? ` (were ${dropped ? 'kept' : 'dropped'})` : '';
    differences.push({ key: 'dropKinds', words: `${KIND_WORDS[kind]} ${dropped ? 'dropped' : 'kept'}${was}` });
  }
  return differences;
}

/** The name of a selection that was given none, from what was changed. */
export function madeName(from: SelectionSettings, to: SelectionSettings, known: KnownSettings): string {
  return differenceOfSettings(from, to, known).map((d) => d.words).join(', ') || 'Same settings as before';
}
