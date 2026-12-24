// The walk topic in the wizard's steps after the interview.

import React from 'react';
import { walkTopicToSave } from '../../shared/walkTopic';
import type { useWalkTopicOffer } from './useWalkTopicOffer';
import { WalkTopicFields } from './WalkTopicFields';
import { WalkTopicOffer } from './WalkTopicOffer';

/**
 * The offer can come after the user went on, so it waits here until it is taken or refused. A walk
 * topic that is there can be seen and changed; without one there is nothing to show.
 */
export function WalkTopicLater({
  walk: { walkTopic, setWalkTopic, offer, use, refuse },
}: {
  walk: Pick<ReturnType<typeof useWalkTopicOffer>, 'walkTopic' | 'setWalkTopic' | 'offer' | 'use' | 'refuse'>;
}) {
  if (offer) return <WalkTopicOffer offer={offer} onUse={use} onRefuse={refuse} />;
  return walkTopicToSave(walkTopic) ? <WalkTopicFields value={walkTopic} onChange={setWalkTopic} /> : null;
}
