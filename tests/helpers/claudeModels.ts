import { createElement, type ReactNode } from 'react';
import { AppContext } from '../../src/client/appState.js';
import type { ClaudeModels } from '../../src/shared/types.js';

/** What the pages are told of the Claude model of each role: the defaults, with a reader that was chosen. */
export const claudeModels = (on: boolean): ClaudeModels => {
  const of = (usual: string, model = usual) => ({ model, usual });
  return {
    on,
    roles: {
      planner: of('claude-sonnet-5-5'),
      reader: of('claude-haiku-5-5', 'claude-haiku-4-5-20251001'),
      reconciler: of('claude-sonnet-5-5'),
      writer: of('claude-sonnet-5-5'),
      proofreader: of('claude-haiku-5-5'),
      second: of('claude-sonnet-5-5'),
    },
  };
};

/** A page inside the app, with the switch of the chat models on the Claude subscription or on OpenRouter. */
export const withSwitch = (on: boolean, page: ReactNode) =>
  createElement(AppContext.Provider, { value: { status: null, loading: false, refresh: async () => {}, setStatus: () => {}, claude: claudeModels(on) } }, page);
