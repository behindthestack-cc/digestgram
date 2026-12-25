// Under a statement: what it rests on, for each origin (#162). Counted by code from the findings, so
// that excluding one changes it at once.

import React from 'react';
import { placesAsked, statementWords } from '../../shared/originWords';
import type { OriginsView } from '../../shared/origin';
import type { FindingView } from '../../shared/questions';

export function OriginLines({ origins, findings, cited }: { origins: OriginsView; findings: FindingView[]; cited: number[] }) {
  // A statement of counts alone names no finding.
  if (cited.length === 0 || placesAsked(origins).length === 0) return null;
  const numbers = new Set(cited);
  const of = findings.filter((f) => numbers.has(f.number));
  return (
    <ul dir="ltr" className="text-[12.5px] text-muted">
      {placesAsked(origins).map((place) => (
        <li key={place}>
          <bdi>{origins.names[place]}</bdi>: {statementWords(origins, of, place)}
        </li>
      ))}
    </ul>
  );
}
