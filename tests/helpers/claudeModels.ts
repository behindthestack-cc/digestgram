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
