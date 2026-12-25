// The posts of a collection or a selection: filters, one page at a time from the server, and the pager.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Button, Callout, Card, CardHeader, Spinner, cx, formatNumber } from '../ui';
import { CountsNote, countsMissing } from '../PostCounts';
import { DEFAULT_PAGE_SIZE, type PagePost, type PostFilter, type PostPage, type PostScope, type Unjudged } from '../../shared/postPages';
import { PostRow } from './PostRow';
import { commentsApi } from '../comments/api';
import { VerdictPills } from './VerdictPills';
import { SearchResult, matchingPosts } from './SearchResult';
import { addressWithSearch, originInAddress, searchInAddress } from './searchAddress';
import { readQuery } from '../../shared/searchQuery';
import { ComparedVerdicts } from '../compare/ComparedVerdicts';
import { SideVerdicts } from '../combine/SideVerdicts';
import { PostFilters, filterOfDays, type FilterState } from './PostFilters';

export function PostList({
  scope,
  title,
  subtitle,
  initialFilter = {},
  names,
  chosen,
  load,
  body,
}: {
  /** Where the pages come from instead of the scope, such as a group of a comparison (#163). */
  load?: { key: string; page: (filter: PostFilter, after?: string) => Promise<PostPage> };
  /** What stands in the place of a post's text; undefined shows the text. */
  body?: (post: PagePost) => React.ReactNode;
  /** Of a selection chosen from findings (#113) or combined (#160). */
  chosen?: Unjudged;
  scope: PostScope;
  title: string;
  subtitle: string;
  initialFilter?: FilterState;
  /** What the two selections are called, where two are compared. */
  names?: [string, string];
}) {
  const [filter, setFilter] = useState<FilterState>(() => ({
    ...initialFilter,
    q: (typeof window !== 'undefined' && searchInAddress(window.location.hash)) || undefined,
    origin: (typeof window !== 'undefined' && originInAddress(window.location.hash)) || undefined,
  }));
  // The cursor of each page that was opened, so that "previous" needs no other question.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  /** The page on the screen, which stays there while the next one is asked for, with the search it answers. */
  const [loaded, setLoaded] = useState<{ page: PostPage; key: string; start: number; q: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  // Which posts of a selection have comments read, for their links (#123).
  const selectionId = 'selectionId' in scope ? scope.selectionId : null;
  const [commented, setCommented] = useState(new Map<string, { postId: number; setId: string }>());
  useEffect(() => {
    if (selectionId === null) return;
    // Without them the list still shows the posts.
    commentsApi.commentedPosts(selectionId).then((r) => setCommented(new Map(r.posts.map((p) => [`${p.channelId}:${p.msgId}`, p]))), () => {});
  }, [selectionId]);
  const after = cursors[cursors.length - 1];
  const key = JSON.stringify([load?.key ?? scope, filter, after]);
  const page = loaded?.page ?? null;
  const upToDate = loaded?.key === key;
  const query = useMemo(() => readQuery(loaded?.q ?? ''), [loaded]);
  const searching = query.terms.length > 0;
  const withoutCounts = countsMissing(page?.posts ?? []);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    (load ? load.page(filterOfDays(filter), after) : api.postPage(scope, filterOfDays(filter), after))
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
      const origin = originInAddress(window.location.hash) || undefined;
      if (q === filter.q && origin === filter.origin) return;
      setFilter((f) => ({ ...f, q, origin }));
      setCursors([undefined]);
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [filter.q, filter.origin]);

  const change = (next: FilterState) => {
    setFilter(next);
    // Into the address without a new entry in the history, so that "back" leaves the page.
    window.history.replaceState(null, '', addressWithSearch(window.location.hash || '#/', next.q ?? '', next.origin));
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
      <PostFilters filter={filter} counts={page?.counts ?? null} names={names} chosen={chosen} onChange={change} />
      <div ref={top} className="scroll-mt-16" />
      {searching && !error && page ? <SearchResult total={page.total} counts={page.counts} chosen={chosen} /> : null}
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
          {searching && matchingPosts(page) === 0
            ? 'No post matches. A search finds what is written: try a shorter part of the word.'
            : 'No posts match these filters.'}
        </p>
      ) : (
        <div className={cx('divide-y divide-rule', !upToDate && 'opacity-60')}>
          <CountsNote posts={page.posts} />
          {page.posts.map((p) => (
            <PostRow
              key={`${p.channelTgId}:${p.msgId}`}
              post={p}
              pills={p.verdict ? <VerdictPills verdict={p.verdict} /> : null}
              query={query}
              withoutCounts={withoutCounts}
              commentsIn={commented.get(`${p.channelTgId}:${p.msgId}`)}
              body={body?.(p)}
            >
              {p.compared && names ? <ComparedVerdicts compared={p.compared} /> : null}
              {p.sides ? <SideVerdicts sides={p.sides} /> : null}
            </PostRow>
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
