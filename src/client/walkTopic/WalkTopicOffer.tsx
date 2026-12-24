// The interview's offer of a walk topic of its own.

import React from 'react';
import { Button, Callout } from '../ui';
import type { WalkTopic } from '../../shared/walkTopic';

export function WalkTopicOffer({ offer, onUse, onRefuse }: { offer: WalkTopic; onUse: () => void; onRefuse: () => void }) {
  return (
    <Callout tone="accent" title="Your subject is narrower than these channels">
      <p>
        The walk could look for a broader topic, so that it finds more of the channels, while only posts on your topic are kept. It costs
        a second question to Jev for each post that passes the prefilter.
      </p>
      <p className="mt-2 font-medium break-words text-ink" dir="auto">
        {offer.topicStatement}
      </p>
      {offer.coverage.length ? (
        <p className="break-words" dir="auto">
          Covers: {offer.coverage.join('; ')}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={onUse}>
          Walk broader
        </Button>
        <Button size="sm" onClick={onRefuse}>
          Keep one topic
        </Button>
      </div>
    </Callout>
  );
}
