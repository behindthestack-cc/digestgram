// How the pages learn that the switch of the chat models is on the Claude subscription, and what they say then.

import { useApp } from './appState';
import { claudeName, type ChosenRole } from '../shared/subscription';

/** Whether the switch is on the Claude subscription. */
export const useOnClaude = (): boolean => useApp().claude?.on === true;

/** The name of the model that a role is asked in place of the one a field names; null on OpenRouter. */
export function useClaudeName(): (role: ChosenRole) => string | null {
  const { claude } = useApp();
  return (role) => (claude?.on ? claudeName(claude.roles[role].model) : null);
}

export const askedInstead = (name: string): string => `${name} is asked instead`;
