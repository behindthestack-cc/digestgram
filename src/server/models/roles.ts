// Which model each chat role is asked: the one that config.yaml names, or with the switch in Settings on
// the Claude subscription that role's Claude model. Everything asks here instead of reading `cfg.llm.*Model`.

import { AsyncLocalStorage } from 'node:async_hooks';
import { chosenClaudeModel, claudeSwitchedOn } from '../appSettings.js';
import { getConfig, type AppConfig } from '../config.js';
import { CHOSEN_ROLES, CLAUDE_MODELS, claudeId, type Role } from '../../shared/subscription.js';

/** The OpenRouter model that config.yaml names for a role, which forms and prompts hold whatever the switch says. */
export function namedModel(role: Role, { llm, scopeCheck }: AppConfig = getConfig()): string {
  const named: Record<Role, () => string> = {
    planner: () => llm.plannerModel,
    filter: () => llm.filterModel,
    reader: () => llm.readerModel || llm.filterModel,
    reconciler: () => llm.reconcilerModel || llm.writerModel,
    writer: () => llm.writerModel,
    proofreader: () => llm.proofreadModel || llm.filterModel,
    second: () => scopeCheck.readerModel,
  };
  return named[role]();
}

/** The Claude model of each role as Settings has it now: the chosen one, or the default. */
function claudeModels(): Record<Role, string> {
  const chosen = CHOSEN_ROLES.flatMap((role) => {
    const model = chosenClaudeModel(role);
    return model ? [[role, claudeId(model)] as const] : [];
  });
  return { ...CLAUDE_MODELS, ...Object.fromEntries(chosen) };
}

/** The Claude models while the switch is on the subscription; null while it is on OpenRouter. */
const switchedNow = (): Record<Role, string> | null => (claudeSwitchedOn() ? claudeModels() : null);

const held = new AsyncLocalStorage<Record<Role, string> | null>();

/**
 * `work` and all it starts asks by the switch and the Claude models as they stand now, however Settings is
 * changed meanwhile: a request of a page, a job, the chain of a refresh. Inside such work they are kept as they were.
 */
export const holdingSource = <T>(work: () => T): T => (held.getStore() === undefined ? held.run(switchedNow(), work) : work());

const asked = (): Record<Role, string> | null => {
  const kept = held.getStore();
  return kept === undefined ? switchedNow() : kept;
};

/** Whether what is asked now goes to the Claude subscription. */
export const onClaude = (): boolean => asked() !== null;

/** The id of the model that a role is asked. */
export const modelOf = (role: Role, cfg?: AppConfig): string => asked()?.[role] ?? namedModel(role, cfg);
