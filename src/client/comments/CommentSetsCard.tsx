// The comments of a selection, as its page lists them, with the way to fetch more.

import React, { useEffect, useState } from 'react';
import { Card, CardHeader, Pill, formatDateTime } from '../ui';
import { countWords } from '../../shared/words';
import type { CommentSetSummary } from '../../shared/comments';
import { commentsApi } from './api';

export function CommentSetsCard({ selectionId }: { selectionId: string }) {
  const [sets, setSets] = useState<CommentSetSummary[]>([]);
  useEffect(() => {
    // Without the list the page still shows the rest.
    commentsApi.sets(selectionId).then((r) => setSets(r.sets), () => {});
  }, [selectionId]);
  return <CommentSets selectionId={selectionId} sets={sets} />;
}

export function CommentSets({ selectionId, sets }: { selectionId: string; sets: CommentSetSummary[] }) {
  return (
    <Card>
      <CardHeader
        title="Comments"
        subtitle="How people answered these posts: the newest comments, without names."
        action={
          <a
            href={`#/selection/${selectionId}/comments`}
            className="inline-flex shrink-0 rounded-md border border-rule bg-card px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-[#f3f0e9]"
          >
            Fetch comments
          </a>
        }
      />
      {sets.length > 0 ? (
        <div className="divide-y divide-rule">
          {sets.map((s) => (
            <a key={s.id} href={`#/comments/${s.id}`} className="block px-5 py-3 hover:bg-[#f7f5ef]">
              <span className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink">
                {formatDateTime(s.createdAt)}
                {s.status === 'being_made' ? <Pill tone="accent">fetching</Pill> : s.status === 'incomplete' ? <Pill tone="warn">incomplete</Pill> : null}
              </span>
              <span className="mt-0.5 block text-[12.5px] text-muted">
                {countWords(s.comments, 'comment')} under {countWords(s.postsWithComments, 'post')}
              </span>
            </a>
          ))}
        </div>
      ) : null}
    </Card>
  );
}
