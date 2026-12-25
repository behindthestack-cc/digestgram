// Under a statement: what it rests on, for each origin (#162). Counted by code from the findings, so
// that excluding one changes it at once.

import React from 'react';
import { countWords } from '../../shared/words';
import { originNumbers, type OriginsView } from '../../shared/origin';
import type { FindingView } from '../../shared/questions';

export function OriginLines({ origins, findings, cited }: { origins: OriginsView; findings: FindingView[]; cited: number[] }) {
  // A statement of counts alone names no finding.
  if (cited.length === 0) return null;
  const numbers = new Set(cited);
  const of = findings.filter((f) => numbers.has(f.number));
  return (
    <ul dir="ltr" className="text-[12.5px] text-muted">
      {origins.names.map((name, place) => {
        const n = originNumbers(of, place);
        const parts = [
          ...(n.findings > 0 || n.comments === 0 ? [`${countWords(n.findings, 'finding')} in ${countWords(n.posts, 'post')} of ${countWords(n.channels, 'channel')}`] : []),
          ...(n.comments > 0 ? [`${countWords(n.comments, 'comment')} under ${countWords(n.underPosts, 'post')}`] : []),
        ];
        return (
          <li key={place}>
            <bdi>{name}</bdi>: {parts.join(' and ')}, of {countWords(origins.read[place]!, 'post')} read
          </li>
        );
      })}
    </ul>
  );
}
