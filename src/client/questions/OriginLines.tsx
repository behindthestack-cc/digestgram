// Under a statement: what it rests on, for each origin (#162). Counted by code from the findings, so
// that excluding one changes it at once.

import React from 'react';
import { placesAsked, statementWords } from '../../shared/originWords';
import type { OriginsView } from '../../shared/origin';
import type { FindingView } from '../../shared/questions';

/** How many findings' numbers a line names. */
const SHOWN = 10;

export function OriginLines({ origins, findings, cited }: { origins: OriginsView; findings: FindingView[]; cited: number[] }) {
  // A statement of counts alone names no finding.
  if (cited.length === 0 || placesAsked(origins).length === 0) return null;
  const numbers = new Set(cited);
  const of = findings.filter((f) => numbers.has(f.number));
  // Where the findings differ in their origins, a part of the statement may rest on one only: say which.
  const differ = new Set(of.map((f) => String(f.origins))).size > 1;
  return (
    // In English also beneath a statement from the right, and on its side.
    <ul className="text-[12.5px] text-muted">
      {placesAsked(origins).map((place) => {
        const own = differ ? of.filter((f) => f.origins?.includes(place)).map((f) => f.number) : [];
        return (
          <li key={place}>
            <bdi dir="ltr">
              <bdi>{origins.names[place]}</bdi>: {statementWords(origins, of, place)}
              {own.length > 0 ? ` · ${own.slice(0, SHOWN).map((n) => `[${n}]`).join(' ')}${own.length > SHOWN ? ` and ${own.length - SHOWN} more` : ''}` : ''}
            </bdi>
          </li>
        );
      })}
    </ul>
  );
}
