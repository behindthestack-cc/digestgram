// What the fetch would take with the settings as they stand, asked of the server after a pause.

import React, { useEffect, useRef, useState } from 'react';
import { latestOnly } from '../selection/latestOnly';
import type { CommentChoice, CommentEstimate } from '../../shared/comments';
import { commentsApi } from './api';
import { estimateWords } from './words';

export function EstimateLine({ selectionId, choice }: { selectionId: string; choice: CommentChoice }) {
  const [estimate, setEstimate] = useState<CommentEstimate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asker = useRef<ReturnType<typeof latestOnly<CommentChoice, CommentEstimate>> | null>(null);
  const settings = JSON.stringify(choice);
  useEffect(() => {
    asker.current = latestOnly<CommentChoice, CommentEstimate>(
      (c) => commentsApi.estimate(selectionId, c),
      (answer) => {
        setEstimate(answer);
        setError(null);
      },
      (err) => {
        setEstimate(null);
        setError(err.message);
      },
      300,
    );
    return () => asker.current!.stop();
  }, [selectionId]);
  useEffect(() => asker.current!.ask(JSON.parse(settings) as CommentChoice), [selectionId, settings]);
  return (
    <p aria-live="polite" className="min-h-5 text-[13px] text-muted">
      {error ?? (estimate ? estimateWords(estimate) : '')}
    </p>
  );
}
