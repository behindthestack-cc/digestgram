// What code worked out about a day (#150). The post's words are set apart, so that words written
// from right to left don't turn the sentence around.

import React from 'react';
import type { DayMark } from '../../shared/dayMark';

export function DayMarkLong({ mark }: { mark: DayMark }) {
  const at = mark.long.indexOf(mark.words);
  if (at < 0) return <>{mark.long}</>;
  return (
    <>
      {mark.long.slice(0, at)}
      <bdi>{mark.words}</bdi>
      {mark.long.slice(at + mark.words.length)}
    </>
  );
}

/** In a cell of the table: a few words, the whole sentence when opened. */
export function DayMarkCell({ mark }: { mark: DayMark }) {
  return (
    <details className="mt-1 text-[12px] text-ink">
      <summary className="cursor-pointer rounded bg-[#fdf3d8] px-1.5 py-0.5 break-words [overflow-wrap:anywhere]">Day doesn’t fit: {mark.short}</summary>
      <p className="mt-1 break-words [overflow-wrap:anywhere]">
        <DayMarkLong mark={mark} />
      </p>
    </details>
  );
}
