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

export function MadeFor({ selectionId, ready }: { selectionId: string; ready: boolean }) {
  const [question, setQuestion] = useState<string | null>(null);
  useEffect(() => {
    let over = false;
    scopeApi.madeFor(selectionId).then(
      (r) => !over && setQuestion(r.madeFor?.question ?? null),
      () => {},
    );
    return () => {
      over = true;
    };
  }, [selectionId]);
  return question === null ? null : <MadeForView selectionId={selectionId} question={question} ready={ready} />;
}
