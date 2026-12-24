// The posts of a collection or a selection: filters, one page at a time from the server, and the pager.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Button, Callout, Card, CardHeader, Pill, Spinner, cx, formatNumber } from '../ui';
import { reasonWords } from '../../shared/reasons';
import { isWithoutAnswer } from '../../shared/verdicts';
import { JevPill } from '../JevPill';
import { COUNTS_NOTE } from '../PostCounts';
import { DEFAULT_PAGE_SIZE, type PagePost, type PostPage, type PostScope } from '../../shared/postPages';
import { PostRow } from './PostRow';
import { SearchResult } from './SearchResult';
import { addressWithSearch, searchInAddress } from './searchAddress';
import { readQuery } from '../../shared/searchQuery';
import { PostFilters, STAGE_WORDS, filterOfDays, type FilterState } from './PostFilters';

/** Where the selection left the post, and what Jev said about it. */
function VerdictPills({ verdict }: { verdict: NonNullable<PagePost['verdict']> }) {
  const { stage, reason, jev } = verdict;
  // Jev's own pill says that a post is without an answer, and why.
  if (jev && isWithoutAnswer(jev.reason)) return <JevPill verdict={jev} />;
  const tone = stage === 'kept' ? 'ok' : stage === 'no_answer' ? 'warn' : stage === 'dropped_jev' ? 'neutral' : 'bad';
  return (
    <>
      <Pill tone={tone} wrap>
        {STAGE_WORDS[stage]}
        {stage === 'dropped_prefilter' && reason ? `: ${reasonWords(reason)}` : ''}
      </Pill>
      {jev && stage !== 'dropped_prefilter' ? <JevPill verdict={jev} /> : null}
    </>
  );
}

export function PostList({ scope, title, subtitle }: { scope: PostScope; title: string; subtitle: string }) {
  const [filter, setFilter] = useState<FilterState>(() => ({
    q: (typeof window !== 'undefined' && searchInAddress(window.location.hash)) || undefined,
  }));
  // The cursor of each page that was opened, so that "previous" needs no other question.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  /** The page on the screen, which stays there while the next one is asked for, with the search it answers. */
  const [loaded, setLoaded] = useState<{ page: PostPage; key: string; start: number; q: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const after = cursors[cursors.length - 1];
  const key = JSON.stringify([scope, filter, after]);
  const page = loaded?.page ?? null;
  const upToDate = loaded?.key === key;
  const query = useMemo(() => readQuery(loaded?.q ?? ''), [loaded]);
  const searching = query.terms.length > 0;

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .postPage(scope, filterOfDays(filter), after)
      .then((r) => {
        if (!cancelled) setLoaded({ page: r, key, start: (cursors.length - 1) * DEFAULT_PAGE_SIZE, q: filter.q ?? '' });
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
    // The key stands for the scope, the filter and the cursor.
  }, [key]);

  // Another search in the address while the page is open, such as from a pasted link.
  useEffect(() => {
    const follow = () => {
      const q = searchInAddress(window.location.hash) || undefined;
      if (q === filter.q) return;
      setFilter((f) => ({ ...f, q }));
      setCursors([undefined]);
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [filter.q]);

  const change = (next: FilterState) => {
    setFilter(next);
    // Into the address without a new entry in the history, so that "back" leaves the page.
    window.history.replaceState(null, '', addressWithSearch(window.location.hash || '#/', next.q ?? ''));
    setCursors([undefined]);
  };

  /** To another page, whose first post is at the top of the list and not where the pager is. */
  const turn = (next: (string | undefined)[]) => {
    setCursors(next);
    top.current?.scrollIntoView();
  };

  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      <PostFilters filter={filter} counts={page?.counts ?? null} onChange={change} />
      <div ref={top} className="scroll-mt-16" />
      {searching && !error && page ? <SearchResult total={page.total} counts={page.counts} /> : null}
      {error ? (
        <div className="p-5">
          <Callout tone="bad">{error}</Callout>
        </div>
      ) : page === null ? (
        <div className="p-8">
          <Spinner />
        </div>
      ) : page.posts.length === 0 ? (
        <p className="px-5 py-8 text-center text-[13px] text-muted">
          {searching ? 'No post matches. A search finds what is written: try a shorter part of the word.' : 'No posts match these filters.'}
        </p>
      ) : (
        <div className={cx('divide-y divide-rule', !upToDate && 'opacity-60')}>
          <p className="px-5 py-2 text-[12px] leading-snug text-muted">{COUNTS_NOTE}</p>
          {page.posts.map((p) => (
            <PostRow key={`${p.channelTgId}:${p.msgId}`} post={p} pills={p.verdict ? <VerdictPills verdict={p.verdict} /> : null} query={query} />
          ))}
        </div>
      )}
      {loaded && loaded.page.total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-5 py-3 text-[12.5px] text-muted">
          <span>
            Posts {formatNumber(loaded.start + 1)}–{formatNumber(loaded.start + loaded.page.posts.length)} of {formatNumber(loaded.page.total)}, newest first
          </span>
          <span className="flex gap-2">
            <Button size="sm" disabled={cursors.length === 1} onClick={() => turn(cursors.slice(0, -1))}>
              Previous
            </Button>
            <Button size="sm" disabled={!upToDate || !loaded.page.next} onClick={() => loaded.page.next && turn([...cursors, loaded.page.next])}>
              Next
            </Button>
          </span>
        </div>
      ) : null}
    </Card>
  );
}
