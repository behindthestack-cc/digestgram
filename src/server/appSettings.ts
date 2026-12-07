import { getConfig } from './config.js';
import { getSetting, setSetting } from './db.js';
import type { EffortChoice, GlobalSettings, ReasoningEffort } from '../shared/types.js';

/**
 * Global settings the app can change at runtime. config/config.yaml stays the source of
 * truth; whatever the settings page saves is stored in SQLite and wins over the file, so
 * hand-edited YAML (comments and all) is never rewritten.
 */

export const EFFORT_CHOICES: readonly EffortChoice[] = ['minimal', 'low', 'medium', 'high', 'none'];

const KEYS = {
  reasoningEffort: 'config:llm.reasoningEffort',
  plannerReasoningEffort: 'config:llm.plannerReasoningEffort',
} as const;

type Field = keyof typeof KEYS;

function isChoice(value: string | null): value is EffortChoice {
  return value !== null && (EFFORT_CHOICES as readonly string[]).includes(value);
}

/** The stored override, or null when the app has never changed this field. */
function override(field: Field): EffortChoice | null {
  const raw = getSetting(KEYS[field]);
  return isChoice(raw) ? raw : null;
}

const fromYaml = (effort: ReasoningEffort | null): EffortChoice => effort ?? 'none';
const toEffort = (choice: EffortChoice): ReasoningEffort | null => (choice === 'none' ? null : choice);

/**
 * Effort for every chat call that does not carry its own: the cheap filter, the writer and
 * the seed ranking. A project's own setting overrides it.
 */
export function globalEffort(): ReasoningEffort | null {
  const cfg = getConfig();
  return toEffort(override('reasoningEffort') ?? fromYaml(cfg.llm.reasoningEffort));
}

/**
 * The effort a chat call actually uses: the call's own value when it carries one (null
 * means none), otherwise the Settings override or config.yaml. llm.ts's chat applies this.
 */
export function effectiveEffort(explicit: ReasoningEffort | null | undefined): ReasoningEffort | null {
  return explicit !== undefined ? explicit : globalEffort();
}

/**
 * Effort for the planner's lookup, interview rounds and summary. These two shape everything downstream —
 * the topic statement is the contract the classifier and the writer are held to — so they
 * think harder than the rest by default.
 */
export function plannerEffort(): ReasoningEffort | null {
  const cfg = getConfig();
  return toEffort(override('plannerReasoningEffort') ?? fromYaml(cfg.llm.plannerReasoningEffort));
}

export function readGlobalSettings(): GlobalSettings {
  const cfg = getConfig();
  const yaml = {
    reasoningEffort: fromYaml(cfg.llm.reasoningEffort),
    plannerReasoningEffort: fromYaml(cfg.llm.plannerReasoningEffort),
  };
  const over = { reasoningEffort: override('reasoningEffort'), plannerReasoningEffort: override('plannerReasoningEffort') };
  return {
    reasoningEffort: over.reasoningEffort ?? yaml.reasoningEffort,
    plannerReasoningEffort: over.plannerReasoningEffort ?? yaml.plannerReasoningEffort,
    source: {
      reasoningEffort: over.reasoningEffort === null ? 'yaml' : 'app',
      plannerReasoningEffort: over.plannerReasoningEffort === null ? 'yaml' : 'app',
    },
    yaml,
  };
}

/** `null` clears the stored override and falls back to config/config.yaml. */
export function writeGlobalSettings(patch: {
  reasoningEffort?: EffortChoice | null;
  plannerReasoningEffort?: EffortChoice | null;
}): GlobalSettings {
  for (const field of Object.keys(KEYS) as Field[]) {
    const value = patch[field];
    if (value === undefined) continue;
    setSetting(KEYS[field], value);
  }
  return readGlobalSettings();
}
