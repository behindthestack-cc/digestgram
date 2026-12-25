// On a selection made from a way out: the question it was made for, and the way to ask it (#149).

import React, { useEffect, useState } from 'react';
import { scopeApi } from './api';
import { Card, CardHeader } from '../ui';

export function MadeForView({ selectionId, question, ready }: { selectionId: string; question: string; ready: boolean }) {
  return (
    <Card>
      <CardHeader title="Made for your question" />
      <div className="space-y-3 px-5 py-4 text-[13px] break-words">
        <p dir="auto" className="text-ink">
          {question}
        </p>
        {ready ? (
          <p>
            <a className="inline-block rounded-md bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-[#9d3923]" href={`#/selection/${selectionId}/ask?made=1`}>
              Ask the same question
            </a>
          </p>
        ) : (
          <p className="text-muted">You can ask it when the selection is made.</p>
        )}
      </div>
    </Card>
  );
}

/** On a selection made because a digest's check found that the filter left out posts (#148). */
export const MADE_FOR_CRITERIA = 'Made with lower thresholds, because a check found that the filter left out posts that its criteria ask for.';

export function MadeFor({ selectionId, ready }: { selectionId: string; ready: boolean }) {
  const [madeFor, setMadeFor] = useState<{ question: string; about?: 'criteria' } | null>(null);
  useEffect(() => {
    let over = false;
    scopeApi.madeFor(selectionId).then(
      (r) => !over && setMadeFor(r.madeFor),
      () => {},
    );
    return () => {
      over = true;
    };
  }, [selectionId]);
  if (madeFor === null) return null;
  if (madeFor.about === 'criteria') return <p className="text-[13px] break-words text-muted">{MADE_FOR_CRITERIA}</p>;
  return <MadeForView selectionId={selectionId} question={madeFor.question} ready={ready} />;
}
