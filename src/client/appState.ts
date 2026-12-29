import { createContext, useContext } from 'react';
import type { ClaudeModels, SetupStatus } from '../shared/types';

export interface AppState {
  status: SetupStatus | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setStatus: (s: SetupStatus) => void;
  /** Null until it is known, which the pages take as OpenRouter. */
  claude?: ClaudeModels | null;
}

export const AppContext = createContext<AppState>({
  status: null,
  loading: true,
  refresh: async () => {},
  setStatus: () => {},
});

export const useApp = () => useContext(AppContext);
