// What Setup and the switch say of a Claude Code that can't be used.

import type { ClaudeCodeStatus } from './types.js';

/** What is wrong, by the state that isn't “working”. */
export const CLAUDE_PROBLEMS = {
  'not-installed': 'Claude Code is not installed on the computer that runs Digestgram.',
  'not-logged-in': 'Claude Code is installed, but nobody is logged in.',
  outdated: 'This version of Claude Code is too old for Digestgram.',
  refused: 'Claude Code is logged in, but the login or token was refused.',
  'paid-login': 'This login costs dollars, such as an Anthropic Console account, so Digestgram does not use it. Log in with your Claude plan.',
  'no-reply': 'Claude Code is there but did not answer.',
} as const;

/** Why the switch stays on OpenRouter. */
export function claudeRefusedWords(found: ClaudeCodeStatus): string {
  const which = found.state === 'not-answering' ? found.why : (found.state as 'not-installed' | 'not-logged-in');
  return `The chat models stay on OpenRouter. ${CLAUDE_PROBLEMS[which]} The Setup page says what to run.`;
}
