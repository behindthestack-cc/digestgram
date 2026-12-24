// The comment sets of a selection, as its page lists them.

import React, { useEffect, useState } from 'react';
import { Card, CardHeader, Pill, formatDateTime } from '../ui';
import { countWords } from '../../shared/words';
import type { CommentSetSummary } from '../../shared/comments';
import { commentsApi } from './api';
import { madeWords } from './words';

export function CommentSetsCard({ selectionId }: { selectionId: string }) {
  const [sets, setSets] = useState<CommentSetSummary[]>([]);
  useEffect(() => {
    // Without the list the page still shows the rest.
    commentsApi.sets(selectionId).then((r) => setSets(r.sets), () => {});
  }, [selectionId]);
  return <CommentSets sets={sets} />;
}

export function CommentSets({ sets }: { sets: CommentSetSummary[] }) {
  if (sets.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Comments" subtitle="What was fetched for this selection." />
      <div className="divide-y divide-rule">
        {sets.map((s) => (
          <a key={s.id} href={`#/comments/${s.id}`} className="block px-5 py-3 hover:bg-[#f7f5ef]">
            <span className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink">
              {formatDateTime(s.createdAt)}
              {s.status === 'being_made' ? <Pill tone="accent">fetching</Pill> : s.status === 'incomplete' ? <Pill tone="warn">incomplete</Pill> : null}
            </span>
            <span className="mt-0.5 block text-[12.5px] text-muted">
              {countWords(s.comments, 'comment')} under {countWords(s.postsWithComments, 'post')} · {madeWords(s.settings)}
            </span>
          </a>
        ))}
      </div>
    </Card>
  );
}
