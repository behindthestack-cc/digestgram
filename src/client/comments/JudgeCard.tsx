// Asking Jev about the comments of a set that have no answer, with the cost before it.

import React, { useEffect, useState } from 'react';
import { Button, Callout, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import type { CommentSetView, JudgingCost } from '../../shared/comments';
import { commentsApi } from './api';
import { costWords } from './words';

export function JudgeCard({ set, onAsked }: { set: CommentSetView; onAsked: () => void }) {
  const waiting = set.posts.reduce((n, p) => n + p.reaction.open + p.reaction.without, 0);
  const judged = set.posts.reduce((n, p) => n + p.reaction.judged, 0);
  const [cost, setCost] = useState<JudgingCost | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // Without the figure the page still offers to ask.
    if (waiting > 0) commentsApi.judgingCost(set.id).then(setCost, () => {});
  }, [set.id, waiting]);
  if (waiting === 0) return null;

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
    <Callout tone="warn" title={judged === 0 ? 'Jev hasn’t judged these comments yet' : `${countWords(waiting, 'comment has', 'comments have')} no answer`}>
      {last?.status === 'failed' && last.error ? <p>{last.error}</p> : null}
      {last?.status === 'cancelled' ? <p>The judging was cancelled. What Jev had answered stays.</p> : null}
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
            Ask Jev about the {formatNumber(waiting)} {waiting === 1 ? 'comment' : 'comments'} without an answer
          </Button>
          {cost ? <p className="mt-1">{cost.costUsd === null ? 'What it costs can’t be said now; the job shows it.' : `It costs ${costWords(cost.costUsd)}, a rough figure.`}</p> : null}
        </>
      )}
      {error ? <p className="text-bad">{error}</p> : null}
    </Callout>
  );
}
