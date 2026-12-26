import { createContext, useContext } from 'react';
import type { SetupStatus } from '../shared/types';

export interface AppState {
  status: SetupStatus | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setStatus: (s: SetupStatus) => void;
}

export const AppContext = createContext<AppState>({
  status: null,
  loading: true,
  refresh: async () => {},
  setStatus: () => {},
});

export const useApp = () => useContext(AppContext);
