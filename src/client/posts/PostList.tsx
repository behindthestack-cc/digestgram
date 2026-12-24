// The posts of a collection or a selection: filters, one page at a time from the server, and the pager.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Button, Callout, Card, CardHeader, Spinner, formatNumber } from '../ui';
import { COUNTS_NOTE } from '../PostCounts';
import { DEFAULT_PAGE_SIZE, type PostPage, type PostScope } from '../../shared/postPages';
import { PostRow } from './PostRow';
import { VerdictPills } from './VerdictPills';
import { ComparedVerdicts } from '../compare/ComparedVerdicts';
import { PostFilters, filterOfDays, type FilterState } from './PostFilters';

export function PostList({
  scope,
  title,
  subtitle,
  initialFilter = {},
  names,
}: {
  scope: PostScope;
  title: string;
  subtitle: string;
  initialFilter?: FilterState;
  /** What the two selections are called, where two are compared. */
  names?: [string, string];
}) {
  const [filter, setFilter] = useState<FilterState>(initialFilter);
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
      <PostFilters filter={filter} counts={page?.counts ?? null} names={names} onChange={change} />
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
          <p className="px-5 py-2 text-[12px] leading-snug text-muted">{COUNTS_NOTE}</p>
          {page.posts.map((p) => (
            <PostRow key={`${p.channelTgId}:${p.msgId}`} post={p} pills={p.verdict ? <VerdictPills verdict={p.verdict} /> : null}>
              {p.compared && names ? <ComparedVerdicts compared={p.compared} names={names} /> : null}
            </PostRow>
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
