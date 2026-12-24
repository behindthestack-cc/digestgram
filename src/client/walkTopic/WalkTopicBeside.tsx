// The walk topic of a collection, beside criteria that differ from it. It never blocks.

import React from 'react';
import { Callout } from '../ui';
import type { WalkTopic } from '../../shared/walkTopic';

export function WalkTopicBeside({ topic }: { topic: WalkTopic }) {
  return (
    <Callout tone="neutral" title="The collection was walked for another topic">
      <p className="break-words" dir="auto">
        {topic.topicStatement}
        {topic.coverage.length ? ` Covers: ${topic.coverage.join('; ')}` : ''}
      </p>
      <p className="mt-1 text-muted">Your criteria differ from it: posts about other subjects are in this collection only by chance.</p>
    </Callout>
  );
}
