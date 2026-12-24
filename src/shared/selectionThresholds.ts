// Which thresholds a new selection uses, and where each comes from. The config, and so the run, the
// form for a new selection and the Settings page, all go by `selectionThreshold`.

/** The walk's thresholds as config.yaml shipped them in releases 0.4.0 and 0.5.0, and still does. */
export const SHIPPED_WALK = { relevanceThreshold: 0.55, minSignal: 0.35 } as const;

/**
 * The values that missed less than a fifth of the relevant posts with this model, in
 * docs/research/jev-languages.md. They say nothing about another model, which scores otherwise.
 */
export const MEASURED = { model: 'typesafe/jev-1.16', relevanceThreshold: 0.3, minSignal: 0.15 } as const;

export type ThresholdKey = keyof typeof SHIPPED_WALK;

/** `config` is `selection.*`; `walk` a `jev.*` the user changed; `other_model` the walk's, for a model nobody measured. */
export type ThresholdOrigin = 'config' | 'walk' | 'other_model' | 'default';

export interface Threshold {
  value: number;
  from: ThresholdOrigin;
}

/**
 * A value the user typed that equals the shipped one can't be told apart from it, and counts as
 * shipped.
 */
export function selectionThreshold(key: ThresholdKey, set: { selection: number | undefined; walk: number; model: string }): Threshold {
  if (set.selection !== undefined) return { value: set.selection, from: 'config' };
  if (set.walk !== SHIPPED_WALK[key]) return { value: set.walk, from: 'walk' };
  if (set.model !== MEASURED.model) return { value: set.walk, from: 'other_model' };
  return { value: MEASURED[key], from: 'default' };
}

export const ORIGIN_WORDS: Record<ThresholdOrigin, string> = {
  config: 'selection.* in config.yaml',
  walk: 'the walk’s value, which you changed',
  other_model: `the walk’s value: the lower ones were measured for ${MEASURED.model} only`,
  default: 'the default',
};
