// Marking the posts to fetch comments for, in a selection that can have hundreds.

import React, { useMemo, useState } from 'react';
import { Button, Input, Select, formatDay, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import type { CommentCandidate } from '../../shared/comments';

const numberOf = (p: CommentCandidate) => (typeof p.comments === 'number' ? p.comments : -1);
const commentWords = (p: CommentCandidate) =>
  p.comments === null ? 'number of comments unknown' : p.comments === 'none' ? 'no comments' : countWords(p.comments, 'comment');

/** The posts whose words or channel hold the search, in the order asked for. */
export function postsToMark(posts: CommentCandidate[], search: string, sort: 'comments' | 'newest'): CommentCandidate[] {
  const words = search.trim().toLocaleLowerCase();
  const found = posts.filter((p) => `${p.excerpt} ${p.channelTitle}`.toLocaleLowerCase().includes(words));
  return found.sort((a, b) => (sort === 'comments' ? numberOf(b) - numberOf(a) : 0) || b.date - a.date);
}

/** Marks a post, or takes its mark away. */
export function toggled(marked: Set<number>, id: number): Set<number> {
  const next = new Set(marked);
  if (!next.delete(id)) next.add(id);
  return next;
}

export function MarkPosts({ posts, marked, onChange }: { posts: CommentCandidate[]; marked: Set<number>; onChange: (marked: Set<number>) => void }) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'comments' | 'newest'>('comments');
  const shown = useMemo(() => postsToMark(posts, search, sort), [posts, search, sort]);
  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input aria-label="Search the posts" placeholder="Search words or a channel" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select aria-label="Sort the posts" className="sm:w-60 sm:shrink-0" value={sort} onChange={(e) => setSort(e.target.value as 'comments' | 'newest')}>
          <option value="comments">Most comments first</option>
          <option value="newest">Newest first</option>
        </Select>
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink">
        <strong>{formatNumber(marked.size)} marked</strong>
        <Button size="sm" variant="ghost" onClick={() => onChange(new Set([...marked, ...shown.map((p) => p.postId)]))}>
          Mark all shown
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onChange(new Set())}>
          Clear
        </Button>
      </p>
      <ul className="thin-scroll max-h-[26rem] divide-y divide-rule overflow-y-auto rounded-md border border-rule">
        {shown.map((p) => (
          <li key={p.postId}>
            <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-[#f7f5ef]">
              <input type="checkbox" className="mt-1 shrink-0" checked={marked.has(p.postId)} onChange={() => onChange(toggled(marked, p.postId))} />
              <span className="min-w-0">
                <span dir="auto" className="line-clamp-2 text-[13px] break-words text-ink [overflow-wrap:anywhere]">
                  {p.excerpt}
                </span>
                <span className="block text-[12px] break-words text-muted">
                  <bdi>{p.channelTitle}</bdi> · {formatDay(p.date)} · {commentWords(p)}
                </span>
              </span>
            </label>
          </li>
        ))}
        {shown.length === 0 ? <li className="px-3 py-4 text-[13px] text-muted">No post matches.</li> : null}
      </ul>
    </div>
  );
}
