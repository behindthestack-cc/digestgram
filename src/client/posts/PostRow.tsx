// One post in a list. The pills say what was decided about it; its text is untrusted and may be in any script.

import React, { useState } from 'react';
import { Pill, formatNumber } from '../ui';
import { PostCounts } from '../PostCounts';
import type { CommentCount, Reactions } from '../../shared/postCounts';

export interface PostRowPost {
  channelTitle: string;
  url: string;
  date: number;
  text: string;
  views: number;
  isForward: boolean;
  comments: CommentCount;
  reactions: Reactions;
}

export function PostRow({ post, pills, children }: { post: PostRowPost; pills?: React.ReactNode; children?: React.ReactNode }) {
  const [whole, setWhole] = useState(false);
  const long = post.text.length > 300 || post.text.split('\n').length > 4;
  return (
    <article className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
        <span className="max-w-full min-w-0 font-medium break-words text-ink" dir="auto">
          {post.channelTitle}
        </span>
        <a className="hover:text-accent" href={post.url} target="_blank" rel="noreferrer">
          open ↗
        </a>
        <span>{new Date(post.date * 1000).toLocaleString()}</span>
        {post.views ? <span>{formatNumber(post.views)} views</span> : null}
        <PostCounts comments={post.comments} reactions={post.reactions} />
        {post.isForward ? <Pill>forward</Pill> : null}
        {pills}
      </div>
      {post.text.trim() === '' ? (
        <p className="mt-2 text-[13px] text-muted italic">This post has no text.</p>
      ) : (
        <p
          dir="auto"
          className={`mt-2 text-[13.5px] break-words whitespace-pre-line text-ink/90 ${long && !whole ? 'line-clamp-4' : ''}`}
        >
          {post.text}
        </p>
      )}
      {long ? (
        <button type="button" onClick={() => setWhole((v) => !v)} className="mt-1 cursor-pointer text-[12px] text-accent">
          {whole ? 'show less' : 'show the whole text'}
        </button>
      ) : null}
      {children}
    </article>
  );
}
