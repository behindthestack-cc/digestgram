// What a fetch would take with the settings as they stand: the time of reading and the cost of
// judging, asked of the server after a pause.

import React, { useEffect, useRef, useState } from 'react';
import { latestOnly } from '../selection/latestOnly';
import { Callout, Card } from '../ui';
import type { CommentChoice, CommentEstimate, JudgingCost } from '../../shared/comments';
import { commentsApi } from './api';
import { costWords, estimateWords } from './words';

/** The answer to the newest settings, or why there is none. */
function useAnswer<A>(ask: (selectionId: string, choice: CommentChoice) => Promise<A>, selectionId: string, choice: CommentChoice) {
  const [answer, setAnswer] = useState<A | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asker = useRef<ReturnType<typeof latestOnly<CommentChoice, A>> | null>(null);
  const settings = JSON.stringify(choice);
  useEffect(() => {
    asker.current = latestOnly<CommentChoice, A>(
      (c) => ask(selectionId, c),
      (a) => {
        setAnswer(a);
        setError(null);
      },
      (err) => {
        setAnswer(null);
        setError(err.message);
      },
      300,
    );
    return () => asker.current!.stop();
  }, [ask, selectionId]);
  useEffect(() => asker.current!.ask(JSON.parse(settings) as CommentChoice), [ask, selectionId, settings]);
  return { answer, error };
}

export function FetchEstimate({ selectionId, choice }: { selectionId: string; choice: CommentChoice }) {
  // How long the reading takes doesn't hang on the user's questions, so typing one doesn't ask for it.
  const reading = useAnswer(commentsApi.estimate, selectionId, { ...choice, questions: undefined });
  // Settings that make no fetch are refused by both; it is said once.
  const judging = useAnswer(commentsApi.fetchCost, selectionId, choice);
  return <FetchTakes estimate={reading.answer} error={reading.error} cost={judging.answer} costUnknown={judging.error !== null} />;
}

export function FetchTakes({
  estimate,
  error,
  cost,
  costUnknown,
}: {
  estimate: CommentEstimate | null;
  /** Why these settings make no fetch. */
  error: string | null;
  cost: JudgingCost | null;
  /** The cost was asked for and there was no answer. */
  costUnknown: boolean;
}) {
  return (
    <Card>
      <div aria-live="polite" className="min-h-16 space-y-1.5 px-5 py-4 text-[13px] leading-relaxed text-muted">
        <p className="font-medium text-ink">What it takes</p>
        <p>{error ?? (estimate ? estimateWords(estimate) : '')}</p>
        {estimate && cost ? <JudgingLine cost={cost} /> : null}
        {estimate && costUnknown ? <p>{COST_UNKNOWN}</p> : null}
      </div>
    </Card>
  );
}

const COST_UNKNOWN = 'Judging the comments costs money, but how much can’t be said now; the job shows it.';

/** What judging will cost, or why the comments are only fetched. */
function JudgingLine({ cost }: { cost: JudgingCost }) {
  if (cost.blocked) {
    return (
      <Callout tone="warn" title="The comments are fetched, but not judged">
        {cost.blocked} You can ask Jev later, on the page of the set.
      </Callout>
    );
  }
  if (cost.comments === 0) return null;
  return (
    <p>
      {cost.costUsd === null
        ? COST_UNKNOWN
        : `Judging the comments costs ${costWords(cost.costUsd)}. It is a rough figure, because nobody knows their length yet; the job shows the real one.`}
    </p>
  );
}
