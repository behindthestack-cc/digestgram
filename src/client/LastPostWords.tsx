// When a channel last posted, as the lookup's panel and the suggestions say it (#59).

import React from 'react';
import { Pill } from './ui';
import { lastPostWords, type LastPost } from '../shared/silentChannel';

/** A silent channel and one without posts are marked. The mark stays whole; what stands next to it gives way. */
export function LastPostWords({ lastPost, silent }: { lastPost: LastPost; silent: boolean }) {
  const words = lastPostWords(lastPost, silent, Date.now() / 1000);
  return silent || lastPost === 'none' ? (
    <Pill tone="warn" className="shrink-0">
      {words}
    </Pill>
  ) : (
    <span className="text-[12px] text-muted">{words}</span>
  );
}
