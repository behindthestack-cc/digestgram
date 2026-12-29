import { getConfig } from './config.js';
import { getSetting, setSetting } from './db.js';
import type { Role } from '../shared/subscription.js';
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
  readerReasoningEffort: 'config:llm.readerReasoningEffort',
  reconcilerReasoningEffort: 'config:llm.reconcilerReasoningEffort',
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
 * Effort for every chat call that does not carry its own: the writer, the proofreader and the seed ranking.
 * A project's own setting overrides it; the proofreader is never asked for more than low (proofread.ts).
 * The readers and the reconciler have their own.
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
 * Effort for the planner's lookup, interview rounds and summary. They shape everything downstream
 * (the brief is what Jev, the readers and the writer are held to), so they think
 * harder than the rest by default.
 */
export function plannerEffort(): ReasoningEffort | null {
  const cfg = getConfig();
  return toEffort(override('plannerReasoningEffort') ?? fromYaml(cfg.llm.plannerReasoningEffort));
}

/**
 * Effort of every reader, of a question and of a digest. Their own, because they read much and
 * extract: on real posts low and medium found the same, and medium's thinking ran a big part into
 * its output limit.
 */
export function readerEffort(): ReasoningEffort | null {
  const cfg = getConfig();
  return toEffort(override('readerReasoningEffort') ?? fromYaml(cfg.llm.readerReasoningEffort));
}

/**
 * Effort of the reconciler of a question. Its own, because it groups many findings: with medium its
 * thinking took all the room of a request and no answer came.
 */
export function reconcilerEffort(): ReasoningEffort | null {
  const cfg = getConfig();
  return toEffort(override('reconcilerReasoningEffort') ?? fromYaml(cfg.llm.reconcilerReasoningEffort));
}

export function readGlobalSettings(): GlobalSettings {
  const cfg = getConfig();
  const yaml = {
    reasoningEffort: fromYaml(cfg.llm.reasoningEffort),
    plannerReasoningEffort: fromYaml(cfg.llm.plannerReasoningEffort),
    readerReasoningEffort: fromYaml(cfg.llm.readerReasoningEffort),
    reconcilerReasoningEffort: fromYaml(cfg.llm.reconcilerReasoningEffort),
  };
  const over = {
    reasoningEffort: override('reasoningEffort'),
    plannerReasoningEffort: override('plannerReasoningEffort'),
    readerReasoningEffort: override('readerReasoningEffort'),
    reconcilerReasoningEffort: override('reconcilerReasoningEffort'),
  };
  const source = (field: Field) => (over[field] === null ? 'yaml' : 'app');
  return {
    reasoningEffort: over.reasoningEffort ?? yaml.reasoningEffort,
    plannerReasoningEffort: over.plannerReasoningEffort ?? yaml.plannerReasoningEffort,
    readerReasoningEffort: over.readerReasoningEffort ?? yaml.readerReasoningEffort,
    reconcilerReasoningEffort: over.reconcilerReasoningEffort ?? yaml.reconcilerReasoningEffort,
    source: {
      reasoningEffort: source('reasoningEffort'),
      plannerReasoningEffort: source('plannerReasoningEffort'),
      readerReasoningEffort: source('readerReasoningEffort'),
      reconcilerReasoningEffort: source('reconcilerReasoningEffort'),
    },
    yaml,
  };
}

/** `null` clears the stored override and falls back to config/config.yaml. */
export function writeGlobalSettings(patch: {
  reasoningEffort?: EffortChoice | null;
  plannerReasoningEffort?: EffortChoice | null;
  readerReasoningEffort?: EffortChoice | null;
  reconcilerReasoningEffort?: EffortChoice | null;
}): GlobalSettings {
  for (const field of Object.keys(KEYS) as Field[]) {
    const value = patch[field];
    if (value === undefined) continue;
    setSetting(KEYS[field], value);
  }
  return readGlobalSettings();
}

const CLAUDE_SWITCH = 'config:llm.modelSource';

/** The switch “Chat models” of Settings: off, which is OpenRouter, unless it was turned on. */
export const claudeSwitchedOn = (): boolean => getSetting(CLAUDE_SWITCH) === 'claude';

export const switchChatModels = (toClaude: boolean): void => setSetting(CLAUDE_SWITCH, toClaude ? 'claude' : null);

const claudeModelKey = (role: Role): string => `config:llm.claudeModel.${role}`;

/** The Claude model chosen for a role, without the source; null where the default holds. */
export const chosenClaudeModel = (role: Role): string | null => getSetting(claudeModelKey(role));

export const chooseClaudeModel = (role: Role, model: string | null): void => setSetting(claudeModelKey(role), model);

const USAGE_STOP = { on: 'config:usage.stop', percent: 'config:usage.stopPercent' } as const;

/** The usage stop: on, at 80% of the weekly limit, unless Settings says otherwise. */
export const usageStop = (): { on: boolean; percent: number } => ({
  on: getSetting(USAGE_STOP.on) !== 'off',
  percent: Number(getSetting(USAGE_STOP.percent)) || 80,
});

export function setUsageStop({ on, percent }: { on?: boolean; percent?: number }): void {
  if (on !== undefined) setSetting(USAGE_STOP.on, on ? null : 'off');
  if (percent !== undefined) setSetting(USAGE_STOP.percent, String(percent));
}
