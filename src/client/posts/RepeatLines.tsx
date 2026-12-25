import React from 'react';
import type { OriginRepeats } from '../../shared/origin';
import { repeatLines } from '../../shared/originWords';

/** What the removal of repeats took from each origin of a merged collection (#162). */
export function RepeatLines({ names, repeats }: { names: string[]; repeats: OriginRepeats | undefined }) {
  const lines = repeats ? repeatLines(names, repeats) : [];
  if (lines.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-[12.5px] text-muted [overflow-wrap:anywhere]">
      {lines.map(({ name, words }) => (
        <li key={name ?? words}>
          {name === null ? null : (
            <>
              <bdi>{name}</bdi>:{' '}
            </>
          )}
          {words}
        </li>
      ))}
    </ul>
  );
}
