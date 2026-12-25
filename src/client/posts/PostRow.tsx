// One post in a list. The pills say what was decided about it; its text is untrusted and may be in any script.

import React, { useMemo, useState } from 'react';
import { OriginNames } from './OriginNames';
import { Pill, formatDateTime } from '../ui';
import { countWords } from '../../shared/words';
import { markedRanges, type SearchQuery } from '../../shared/searchQuery';
import { MarkedText, excerptStart } from './MarkedText';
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
  /** In a merged collection (#159): the parts that had it. */
  origins?: string[];
  /** Of a combined selection of a merged collection (#160): the parts that had it. */
  parts?: string[];
  /** Its text differs between parts. */
  edited?: boolean;
}

export function PostRow({
  post,
  pills,
  query,
  withoutCounts = false,
  commentsIn,
  body,
  children,
}: {
  /** Stands in the place of the text. */
  body?: React.ReactNode;
  post: PostRowPost;
  pills?: React.ReactNode;
  /** The search that found the post, to mark in its text. */
  query?: SearchQuery;
  /** Leave out comments and reactions, where the list says once that there are none. */
  withoutCounts?: boolean;
  /** The newest comment set that has comments of it (#123). */
  commentsIn?: { postId: number; setId: string };
  children?: React.ReactNode;
}) {
  const [whole, setWhole] = useState(false);
  const long = post.text.length > 300 || post.text.split('\n').length > 4;
  const ranges = useMemo(() => (query ? markedRanges(post.text, query) : []), [post.text, query]);
  return (
    <article className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
        <span className="max-w-full min-w-0 font-medium break-words text-ink" dir="auto">
          {post.channelTitle}
        </span>
        <a className="hover:text-accent" href={post.url} target="_blank" rel="noreferrer">
          open ↗
        </a>
        <span>{formatDateTime(new Date(post.date * 1000).toISOString())}</span>
        {post.views ? <span>{countWords(post.views, 'view')}</span> : null}
        {withoutCounts ? null : <PostCounts comments={post.comments} reactions={post.reactions} />}
        {commentsIn ? (
          <a className="font-medium text-accent underline" href={`#/comments/${commentsIn.setId}?post=${commentsIn.postId}`}>
            read the comments
          </a>
        ) : null}
        {post.isForward ? <Pill>forward</Pill> : null}
        {post.edited ? <Pill tone="warn">edited</Pill> : null}
        {post.origins?.length ? (
          <span className="max-w-full min-w-0 break-words">
            {post.parts ? 'from' : 'in'} <OriginNames names={post.origins} />
          </span>
        ) : null}
        {post.parts?.length ? (
          <span className="max-w-full min-w-0 break-words">
            in the collection <OriginNames names={post.parts} />
          </span>
        ) : null}
        {pills}
      </div>
      {body !== undefined ? (
        body
      ) : post.text.trim() === '' ? (
        <p className="mt-2 text-[13px] text-muted italic">This post has no text.</p>
      ) : (
        <p
          dir="auto"
          className={`mt-2 text-[13.5px] break-words whitespace-pre-line text-ink/90 ${long && !whole ? 'line-clamp-4' : ''}`}
        >
          <MarkedText text={post.text} ranges={ranges} start={long && !whole ? excerptStart(post.text, ranges) : 0} />
        </p>
      )}
      {long && body === undefined ? (
        <button type="button" onClick={() => setWhole((v) => !v)} className="mt-1 cursor-pointer text-[12px] text-accent">
          {whole ? 'show less' : 'show the whole text'}
        </button>
      ) : null}
      {children}
    </article>
  );
}
