// What differs between the snapshots of two selections. Compare shows it, and so does the form for a
// new selection, between the one it started from and what it holds now.

import type { SelectionSnapshot, Value } from '../server/snapshot.js';
import { valueOf } from './snapshotValue.js';

export interface FieldComparison {
  /** Where the value sits in a snapshot, such as `thresholds.minSignal`. */
  key: string;
  first: Value<unknown>;
  second: Value<unknown>;
  /** `unknown` when either side is: nobody can say whether it changed. */
  status: 'same' | 'different' | 'unknown';
}

/** Lists whose order says nothing. Coverage is ranked and filter rules are read in order, so they aren't here. */
const SETS = new Set(['dropKinds', 'prefilter.languages', 'prefilter.adPatterns']);

const UNKNOWN: Value<never> = { origin: 'unknown' };

/** Every value of a snapshot under its key: whatever has an `origin` is one. */
function valuesOf(node: object, prefix = '', into = new Map<string, Value<unknown>>()): Map<string, Value<unknown>> {
  for (const [name, child] of Object.entries(node)) {
    if (typeof child !== 'object' || child === null) continue;
    if ('origin' in child) into.set(prefix + name, child as Value<unknown>);
    else valuesOf(child, `${prefix}${name}.`, into);
  }
  return into;
}

/** The value as text in which the order of an object's keys, and of a set, doesn't show. */
function canonical(value: unknown, isSet: boolean): string {
  const list = isSet && Array.isArray(value) ? [...value].sort() : value;
  return JSON.stringify(list, (_key, v) =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );
}

/**
 * Every value of either snapshot, or of a part of one, in the order of a snapshot. A selection
 * without one knows none. `startedFrom` is left out: it says where a selection comes from, not what
 * it asked of the posts.
 */
export function compareSnapshots(first: Partial<SelectionSnapshot> | null, second: Partial<SelectionSnapshot> | null): FieldComparison[] {
  return compareValues(first, second);
}

/** The same for any two documents whose values have an `origin`, such as two prompts (#111). */
export function compareValues(first: object | null, second: object | null): FieldComparison[] {
  const a = valuesOf(first ?? {});
  const b = valuesOf(second ?? {});
  const keys = new Set([...a.keys(), ...b.keys()]);
  keys.delete('startedFrom');
  return [...keys].map((key) => {
    const one = a.get(key) ?? UNKNOWN;
    const other = b.get(key) ?? UNKNOWN;
    const status =
      one.origin === 'unknown' || other.origin === 'unknown'
        ? 'unknown'
        : canonical(valueOf(one), SETS.has(key)) === canonical(valueOf(other), SETS.has(key))
          ? 'same'
          : 'different';
    return { key, first: one, second: other, status };
  });
}
