// The posts of a collection or a selection: filters, one page at a time from the server, and the pager.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Button, Callout, Card, CardHeader, Pill, Spinner, formatNumber } from '../ui';
import { reasonWords } from '../../shared/reasons';
import { DEFAULT_PAGE_SIZE, type PagePost, type PostPage, type PostScope } from '../../shared/postPages';
import { PostRow } from './PostRow';
import { PostFilters, STAGE_WORDS, filterOfDays, type FilterState } from './PostFilters';

function VerdictPills({ verdict }: { verdict: NonNullable<PagePost['verdict']> }) {
  const { stage, reason, jev } = verdict;
  const tone = stage === 'kept' ? 'ok' : stage === 'no_answer' ? 'warn' : stage === 'dropped_jev' ? 'neutral' : 'bad';
  return (
    <>
      <Pill tone={tone} wrap>
        {STAGE_WORDS[stage]}
        {reason ? `: ${reasonWords(reason)}` : ''}
      </Pill>
      {jev && stage !== 'no_answer' ? (
        <Pill wrap>
          relevance {jev.relevance.toFixed(2)} · substance {jev.signal.toFixed(2)}
          {jev.kind ? ` · ${jev.kind}` : ''}
        </Pill>
      ) : null}
    </>
  );
}

export function PostList({ scope, title, subtitle }: { scope: PostScope; title: string; subtitle: string }) {
  const [filter, setFilter] = useState<FilterState>({});
  // The cursor of each page that was opened, so that "previous" needs no other question.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [page, setPage] = useState<PostPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const after = cursors[cursors.length - 1];
  const key = JSON.stringify([scope, filter]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .postPage(scope, filterOfDays(filter), after)
      .then((r) => {
        if (!cancelled) setPage(r);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
    // The key stands for the scope and the filter.
  }, [key, after]);

  const change = (next: FilterState) => {
    setFilter(next);
    setCursors([undefined]);
  };

  const start = (cursors.length - 1) * DEFAULT_PAGE_SIZE;
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      <PostFilters filter={filter} counts={page?.counts ?? null} onChange={change} />
      {error ? (
        <div className="p-5">
          <Callout tone="bad">{error}</Callout>
        </div>
      ) : page === null ? (
        <div className="p-8">
          <Spinner />
        </div>
      ) : page.posts.length === 0 ? (
        <p className="px-5 py-8 text-center text-[13px] text-muted">No posts match these filters.</p>
      ) : (
        <div className="divide-y divide-rule">
          {page.posts.map((p) => (
            <PostRow key={`${p.channelTgId}:${p.msgId}`} post={p} pills={p.verdict ? <VerdictPills verdict={p.verdict} /> : null} />
          ))}
        </div>
      )}
      {page && page.total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-5 py-3 text-[12.5px] text-muted">
          <span>
            Posts {formatNumber(start + 1)}–{formatNumber(start + page.posts.length)} of {formatNumber(page.total)}, newest first
          </span>
          <span className="flex gap-2">
            <Button size="sm" disabled={cursors.length === 1} onClick={() => setCursors(cursors.slice(0, -1))}>
              Previous
            </Button>
            <Button size="sm" disabled={!page.next} onClick={() => page.next && setCursors([...cursors, page.next])}>
              Next
            </Button>
          </span>
        </div>
      ) : null}
    </Card>
  );
}
