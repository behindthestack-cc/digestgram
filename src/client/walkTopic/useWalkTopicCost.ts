// What the second question of the next run costs; null while unknown or when there is none.

import { useEffect, useState } from 'react';
import { api } from '../api';
import type { WalkTopicCost } from '../../shared/walkTopic';

/** `version` changes when the answer may have: after a save of the project, and after a run. */
export function useWalkTopicCost(projectId: string, version: string): { cost: WalkTopicCost | null; loaded: boolean } {
  const [state, setState] = useState<{ cost: WalkTopicCost | null; loaded: boolean }>({ cost: null, loaded: false });
  useEffect(() => {
    let dropped = false;
    // The old figure stays in sight meanwhile, but says nothing about what was just saved.
    setState((s) => ({ ...s, loaded: false }));
    api
      .walkTopicCost(projectId)
      .then(({ cost }) => !dropped && setState({ cost, loaded: true }))
      // The page works without the figure; the run's page shows what was charged.
      .catch(() => !dropped && setState({ cost: null, loaded: false }));
    return () => {
      dropped = true;
    };
  }, [projectId, version]);
  return state;
}
