// What an old snapshot says, with what stands in for the values that nobody recorded: the refresh
// works from the result, and the page names every value in it that isn't recorded.

import type { SelectionSnapshot, Value } from '../snapshot.js';
import type { Assumed } from '../../shared/refresh.js';
import { SELECTION_FIELDS, selectionValue, type SnapshotField } from '../../shared/snapshotWords.js';
import { valueOf } from '../../shared/snapshotValue.js';

/** Before what is said of one of several things. The name keeps its direction to itself, whatever script it is in. */
export const about = (name: string): string => `“\u2068${name}\u2069”: `;

/** Where a stand-in comes from. */
export const FROM = {
  file: 'the config file as it is now',
  project: 'the project as it is now',
  app: 'the app as it is now',
  digest: 'the project and the config file as they are now',
} as const;

const isValue = (v: unknown): v is Value<unknown> => typeof v === 'object' && v !== null && 'origin' in v;

const known = (v: Value<unknown> | undefined): boolean => v !== undefined && v.origin !== 'unknown';

/** `old` where it says something, and otherwise the value of `now`, marked with where it comes from. */
export function recordedOr<T extends object>(old: unknown, now: T, from: string): T {
  const was = (old ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(now).map(([key, standIn]) => {
      if (isValue(standIn)) return [key, known(was[key] as Value<unknown>) ? was[key] : { origin: 'reconstructed', reconstructed: valueOf(standIn), from }];
      return [key, typeof standIn === 'object' && standIn !== null ? recordedOr(was[key], standIn as object, from) : standIn];
    }),
  ) as T;
}

const words = ({ format = String, value }: SnapshotField): string => {
  const shown = format(valueOf(value));
  return (Array.isArray(shown) ? shown.join(', ') : shown) || 'none';
};

/** Those of the fields that weren't recorded, in words. */
export const assumedOf = (fields: SnapshotField[], prefix = ''): Assumed[] =>
  fields.flatMap((f) => (f.value.origin === 'reconstructed' ? [{ what: `${prefix}${f.label}`, used: words(f), from: f.value.from }] : []));

type Part = 'criteria' | 'thresholds' | 'dropKinds' | 'jev' | 'prefilter';

/** These parts of a selection's settings as fields. */
export const selectionFields = (snapshot: SelectionSnapshot, parts: Part[]): SnapshotField[] =>
  Object.entries(SELECTION_FIELDS)
    .filter(([key]) => (parts as string[]).includes(key.split('.')[0]!))
    .map(([key, field]) => ({ ...field, value: selectionValue(snapshot, key) }));
