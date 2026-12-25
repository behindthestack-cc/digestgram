import React from 'react';
import { SectionTitle } from '../ui';
import { digestOriginWords, SEVERAL_WORDS } from '../../shared/originWords';
import type { DigestMeta } from '../../shared/types';

/** What the writer had of each side of a combined selection, and cited (#162). */
export function DigestOrigins({ origins }: { origins: DigestMeta['origins'] }) {
  if (!origins) return null;
  return (
    <div>
      <SectionTitle>Posts of each side</SectionTitle>
      <ul className="space-y-1.5 [overflow-wrap:anywhere]">
        {origins.names.map((name, i) => (
          <li key={i}>
            <bdi className="font-medium text-ink">{name}</bdi>
            <span className="block text-muted tabular-nums">{digestOriginWords(origins.posts[i]!)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[12.5px] text-muted">{SEVERAL_WORDS}</p>
    </div>
  );
}
