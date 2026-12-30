// What Setup and the switch say of a Claude Code that can't be used.

import { utcTime } from './snapshotWords.js';
import type { ClaudeCodeStatus } from './types.js';

/** What is wrong, by the state that isn't “working”. */
export const CLAUDE_PROBLEMS = {
  'not-installed': 'Claude Code is not installed on the computer that runs Digestgram.',
  'not-logged-in': 'Claude Code is installed, but nobody is logged in.',
  outdated: 'This version of Claude Code is too old for Digestgram.',
  refused: 'Claude Code is logged in, but the login or token was refused.',
  'paid-login': 'This login costs dollars, such as an Anthropic Console account, so Digestgram does not use it. Log in with your Claude plan.',
  'usage-limit': 'A usage limit of your plan is reached.',
  'no-reply': 'Claude Code is there but did not answer.',
} as const;

/** When a reached limit resets, as a sentence of its own; nothing where that isn't the problem or isn't known. */
export const resetWords = (found: ClaudeCodeStatus): string => ('until' in found && found.until !== undefined ? ` It resets on ${utcTime(found.until)}.` : '');

/** Why the switch stays on OpenRouter. */
export function claudeRefusedWords(found: ClaudeCodeStatus): string {
  const which = found.state === 'not-answering' ? found.why : (found.state as 'not-installed' | 'not-logged-in');
  // Nothing can be run against a limit.
  const then = which === 'usage-limit' ? resetWords(found) : ' The Setup page says what to run.';
  return `The chat models stay on OpenRouter. ${CLAUDE_PROBLEMS[which]}${then}`;
}

/** Why the chosen model of a role isn't saved, by how its tiny request failed. */
const MODEL_FAILURES: Partial<Record<string, string>> = {
  'unknown-model': 'Your subscription has no model of that name.',
  'not-installed': CLAUDE_PROBLEMS['not-installed'],
  'not-logged-in': CLAUDE_PROBLEMS['not-logged-in'],
  refused: CLAUDE_PROBLEMS.refused,
  'paid-login': CLAUDE_PROBLEMS['paid-login'],
  'unknown-option': CLAUDE_PROBLEMS.outdated,
  'usage-limit': CLAUDE_PROBLEMS['usage-limit'],
};

export const modelRefusedWords = (model: string, failure: string, role: string, kept: string): string =>
  `${model} wasn’t saved. ${MODEL_FAILURES[failure] ?? CLAUDE_PROBLEMS['no-reply']} The ${role.toLowerCase()} keeps ${kept}.`;
