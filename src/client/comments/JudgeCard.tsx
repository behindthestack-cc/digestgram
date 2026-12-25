// Asking Jev for the answers that the comments of a set lack, with the cost before it.

import React, { useEffect, useState } from 'react';
import { Button, Callout } from '../ui';
import { countWords } from '../../shared/words';
import type { CommentSetView, JudgingCost } from '../../shared/comments';
import { commentsApi } from './api';
import { costWords } from './words';

export function JudgeCard({ set, onAsked }: { set: CommentSetView; onAsked: () => void }) {
  const waiting = set.posts.reduce((n, p) => n + p.waiting, 0);
  const judged = set.posts.reduce((n, p) => n + p.reaction.judged, 0);
  const [cost, setCost] = useState<JudgingCost | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // Without the figure the page still offers to ask.
    if (waiting > 0) commentsApi.judgingCost(set.id).then(setCost, () => {});
  }, [set.id, waiting]);
  if (waiting === 0) return null;
  // Under the posts a question stands with its answers, or with their being missing, so not these.
  const notAsked = set.questions.filter((q) => !set.posts.some((p) => p.own.some((t) => t.id === q.id && t.answered + t.without > 0)));

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      await commentsApi.judge(set.id);
      onAsked();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const last = set.judgedBy;
  return (
    <Callout tone="warn" title={judged === 0 ? 'Jev hasn’t judged these comments yet' : `${countWords(waiting, 'comment lacks', 'comments lack')} an answer`}>
      {last?.status === 'failed' && last.error ? <p>{last.error}</p> : null}
      {last?.status === 'cancelled' ? <p>The judging was cancelled. What Jev had answered stays.</p> : null}
      {notAsked.length > 0 ? (
        <p className="[overflow-wrap:anywhere]">
          Not asked yet:{' '}
          {notAsked.map((q, i) => (
            <React.Fragment key={q.id}>
              {i > 0 ? ', ' : null}“<bdi>{q.words}</bdi>”
            </React.Fragment>
          ))}
        </p>
      ) : null}
      {cost?.blocked ? (
        <p>
          {cost.blocked}{' '}
          <a className="text-accent underline" href="#/setup">
            Open Setup
          </a>
        </p>
      ) : (
        <>
          <Button size="sm" className="mt-1.5 !whitespace-normal text-left" onClick={() => void ask()} loading={busy}>
            {judged === 0 ? `Ask Jev about ${countWords(waiting, 'comment')}` : 'Ask Jev for what is missing'}
          </Button>
          {cost ? <p className="mt-1">{cost.costUsd === null ? 'What it costs can’t be said now; the job shows it.' : `It costs ${costWords(cost.costUsd)}, a rough figure.`}</p> : null}
        </>
      )}
      {error ? <p className="text-bad">{error}</p> : null}
    </Callout>
  );
}
