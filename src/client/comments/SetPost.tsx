// One post of a comment set: what was read of it, and its comments once it is opened.

import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { cx, formatDay, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import type { CommentPostView } from '../../shared/comments';
import { CommentList } from './CommentList';
import { stateWords } from './words';

/** How much of a post is here, and for "most reactions" from how many it was chosen. */
function countsWords({ read, total, pool, whole }: CommentPostView): string | null {
  if (read === 0) return null;
  if (pool !== null && total !== null && !whole) return `${countWords(read, 'comment')}, chosen from the first ${formatNumber(pool)} of ${formatNumber(total)}`;
  return total !== null && total > read ? `${formatNumber(read)} of ${countWords(total, 'comment')}` : countWords(read, 'comment');
}

export function SetPost({ setId, post, running }: { setId: string; post: CommentPostView; running: boolean }) {
  const [open, setOpen] = useState(false);
  const words = stateWords(post, running);
  const counts = countsWords(post);
  return (
    <div className="px-4 py-3 sm:px-5">
      <p dir="auto" className="line-clamp-3 text-[13.5px] break-words text-ink [overflow-wrap:anywhere]">
        {post.excerpt}
      </p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted">
        <span className="min-w-0 break-words" dir="auto">
          {post.channelTitle}
        </span>
        <span>· {formatDay(post.date)}</span>
        <a className="text-accent underline" href={post.url} target="_blank" rel="noreferrer">
          on Telegram
        </a>
      </p>
      {words ? <p className={cx('mt-1 text-[12.5px]', post.state === 'none' ? 'text-muted' : 'text-warn')}>{words}</p> : null}
      {counts ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-1.5 flex cursor-pointer items-center gap-1 text-left text-[13px] font-medium text-accent"
        >
          <ChevronRight className={cx('h-4 w-4 transition-transform', open && 'rotate-90')} />
          {counts}
        </button>
      ) : null}
      {/* A post that is still being read is loaded again when more of it has arrived. */}
      {open ? (
        <div className="mt-2 border-t border-rule">
          {post.whole ? null : <p className="pt-2 text-[12.5px] text-muted">Answers are counted among the comments that were read, so there may be more.</p>}
          <CommentList key={post.read} setId={setId} postId={post.postId} />
        </div>
      ) : null}
    </div>
  );
}
