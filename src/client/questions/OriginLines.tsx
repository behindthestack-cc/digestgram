// Under a statement: what it rests on, for each origin (#162). Counted by code from the findings, so
// that excluding one changes it at once.

import React from 'react';
import { placesAsked, statementWords } from '../../shared/originWords';
import { ownNumbers, type OriginsView } from '../../shared/origin';
import type { FindingView } from '../../shared/questions';
import { References } from './References';

export function OriginLines({ analysisId, origins, findings, cited }: { analysisId: string; origins: OriginsView; findings: FindingView[]; cited: number[] }) {
  // A statement of counts alone names no finding.
  if (cited.length === 0 || placesAsked(origins).length === 0) return null;
  const numbers = new Set(cited);
  const of = findings.filter((f) => numbers.has(f.number));
  return (
    // In English also beneath a statement from the right, and on its side.
    <ul className="text-[12.5px] text-muted">
      {placesAsked(origins).map((place) => {
        const own = ownNumbers(of, place);
        return (
          <li key={place}>
            <bdi dir="ltr">
              <bdi>{origins.names[place]}</bdi>: {statementWords(origins, of, place)}
              {own.length > 0 ? (
                <>
                  {' · '}
                  <References analysisId={analysisId} findings={own} />
                </>
              ) : null}
            </bdi>
          </li>
        );
      })}
    </ul>
  );
}
