// What a digest says when its readers didn't get through every post.

import React from 'react';
import { Callout } from '../ui';

export function UnreadNote({ note }: { note?: string }) {
  return note ? (
    <Callout tone="warn" title="Not every post was read">
      {note}
    </Callout>
  ) : null;
}
