// Which model each chat role is asked: the one that config.yaml names, or with the switch in Settings on
// the Claude subscription that role's Claude model. Everything asks here instead of reading `cfg.llm.*Model`.

import { AsyncLocalStorage } from 'node:async_hooks';
import { claudeSwitchedOn } from '../appSettings.js';
import { getConfig, type AppConfig } from '../config.js';
import { CLAUDE_MODELS, type Role } from '../../shared/subscription.js';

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

const held = new AsyncLocalStorage<boolean>();

/**
 * `work` and all it starts asks by the switch as it stands now, however it is flipped meanwhile: a request
 * of a page, a job, the chain of a refresh. Inside such work it is kept as it was.
 */
export const holdingSource = <T>(work: () => T): T => (held.getStore() === undefined ? held.run(claudeSwitchedOn(), work) : work());

/** Whether what is asked now goes to the Claude subscription. */
export const onClaude = (): boolean => held.getStore() ?? claudeSwitchedOn();

/** The id of the model that a role is asked. */
export const modelOf = (role: Role, cfg?: AppConfig): string => (onClaude() ? CLAUDE_MODELS[role] : namedModel(role, cfg));
