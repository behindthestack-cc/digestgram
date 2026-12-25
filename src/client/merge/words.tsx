// What the pages of merging say in more than one place.

import React from 'react';
import { formatDateTime } from '../ui';
import { NoticeBox } from '../warnings/NoticeBox';
import { unevenTime } from '../../shared/combineWarnings';
import { SHARED_TIME_UNKNOWN } from '../../shared/merge';

const at = (unix: number) => formatDateTime(new Date(unix * 1000).toISOString());

/** The time a part covers: from the start of its window to when its reading ended. */
export const coversWords = (from: number | null, to: number): string =>
  from === null ? `read ${at(to)}; its window wasn’t recorded` : `covers ${at(from)} – ${at(to)}`;

/** Whether the parts cover the same time, where that is worth a word. */
export function SharedTime({ sharedTime, uneven, projectId }: { sharedTime: number | null; uneven: boolean; projectId?: string }) {
  if (uneven) return <NoticeBox notice={unevenTime(sharedTime, projectId)} />;
  if (sharedTime === null) {
    return <p className="text-[12.5px] text-muted">{SHARED_TIME_UNKNOWN}</p>;
  }
  return null;
}
