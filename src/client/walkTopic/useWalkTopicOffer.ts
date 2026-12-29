// The walk topic of a project that is being set up, with the planner's offer of one.

import { useRef, useState } from 'react';
import { api } from '../api';
import type { InterviewSummary, LookupResult } from '../../shared/planner';
import type { WalkTopic } from '../../shared/walkTopic';
import { NO_WALK_TOPIC } from './WalkTopicFields';
import type { Spent } from '../../shared/subscription';

export function useWalkTopicOffer(onCost: (spent: Spent) => void) {
  const [walkTopic, setWalkTopic] = useState<WalkTopic>(NO_WALK_TOPIC);
  const [offer, setOffer] = useState<WalkTopic | null>(null);
  /** The user has decided about an offer: none is made again in this interview. */
  const decided = useRef(false);
  /** Counts the interviews, so that the answer to an earlier one is dropped. */
  const interview = useRef(0);

  return {
    walkTopic,
    setWalkTopic,
    offer,
    reset() {
      interview.current++;
      decided.current = false;
      setOffer(null);
      setWalkTopic(NO_WALK_TOPIC);
    },
    /** Ask for an offer, once the interview summary is there. */
    async ask(description: string, lookup: LookupResult, summary: InterviewSummary) {
      const of = interview.current;
      if (decided.current || lookup.model === null) return;
      try {
        const res = await api.walkTopicSuggestion({ description, lookup, summary });
        onCost(res);
        if (of === interview.current && !decided.current) setOffer(res.walkTopic);
      } catch {
        // The offer is an extra: the interview ends without it.
      }
    },
    use() {
      decided.current = true;
      if (offer) setWalkTopic(offer);
      setOffer(null);
    },
    refuse() {
      decided.current = true;
      setOffer(null);
    },
  };
}
