// What the pages of merging say in more than one place.

import React from 'react';
import { Callout, formatDateTime } from '../ui';

const at = (unix: number) => formatDateTime(new Date(unix * 1000).toISOString());

/** The time a part covers: from the start of its window to when its reading ended. */
export const coversWords = (from: number | null, to: number): string =>
  from === null ? `read ${at(to)}; its window wasn’t recorded` : `covers ${at(from)} – ${at(to)}`;

/** Whether the parts cover the same time, where that is worth a word. */
export function SharedTime({ sharedTime, uneven }: { sharedTime: number | null; uneven: boolean }) {
  if (uneven && sharedTime !== null) {
    return (
      <Callout tone="warn" title="The parts cover different times">
        Of the time that any of them covers, only {Math.floor(sharedTime * 100)} % is covered by all. A difference between them can then be one of
        time and not of sources. To compare numbers, walk again from the project with the same window and merge that collection instead;
        or go on, and compare shares only.
      </Callout>
    );
  }
  if (sharedTime === null) {
    return <p className="text-[12.5px] text-muted">The window of one of them wasn’t recorded, so whether they cover the same time can’t be checked.</p>;
  }
  return null;
}
