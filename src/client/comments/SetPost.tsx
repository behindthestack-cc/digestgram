// One post of a comment set: what was read of it, and its comments once it is opened.

import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { cx, formatDay } from '../ui';
import type { CommentPostView, CommentWay, ShownBy } from '../../shared/comments';
import { CommentList } from './CommentList';
import { Examples } from './Examples';
import { PostReaction } from './PostReaction';
import type { SetQuestion } from '../../shared/commentQuestions';
import { countsWords, shownWords, stateWords } from './words';

export function SetPost({
  setId,
  post,
  way,
  questions,
  running,
  opened = false,
}: {
  setId: string;
  post: CommentPostView;
  way: CommentWay;
  questions: SetQuestion[];
  running: boolean;
  /** With its comments shown from the start, as a link to this post means it. */
  opened?: boolean;
}) {
  /** Which comments of the post are shown, if any. */
  const [shown, setShown] = useState<ShownBy | 'all' | null>(opened ? 'all' : null);
  const [jumpTo, setJumpTo] = useState<number | null>(null);
  const open = shown !== null;
  const show = (by: ShownBy | 'all') => {
    setJumpTo(null);
    setShown(shown === by ? null : by);
  };
  const judged = post.reaction.judged > 0;
  const words = stateWords(post, running);
  const counts = countsWords(post);
  return (
    <div className="px-4 py-3 sm:px-5">
      <p dir="auto" className="line-clamp-3 text-[13.5px] break-words text-ink [overflow-wrap:anywhere]">
        {post.hasText ? post.excerpt : <span className="text-muted italic">A post without text</span>}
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
      <PostReaction post={post} way={way} questions={questions} shown={shown} onShow={show} />
      {judged ? (
        <div className="mt-1.5">
          <Examples setId={setId} postId={post.postId} />
        </div>
      ) : null}
      {counts ? (
        <button
          type="button"
          aria-expanded={shown === 'all'}
          onClick={() => show('all')}
          className="mt-1.5 flex cursor-pointer items-center gap-1 text-left text-[13px] font-medium text-accent"
        >
          <ChevronRight className={cx('h-4 w-4 transition-transform', shown === 'all' && 'rotate-90')} />
          {judged ? 'All comments' : counts}
        </button>
      ) : null}
      {open ? (
        <div className="mt-2 border-t border-rule">
          {post.whole ? null : <p className="pt-2 text-[12.5px] text-muted">Answers are counted among the comments that were read, so there may be more.</p>}
          {shown !== 'all' ? <p className="mt-2 text-[12.5px] font-semibold text-ink">{shownWords(shown, questions)}</p> : null}
          {/* Loaded again when more of the post has been read or judged. */}
          <CommentList
            key={`${shown} ${post.read} ${post.reaction.judged} ${post.own.map((t) => `${t.answered}+${t.without}`).join()}`}
            setId={setId}
            postId={post.postId}
            show={shown === 'all' ? null : shown}
            questions={questions}
            jumpTo={jumpTo}
            onShowAll={(msgId) => {
              setJumpTo(msgId);
              setShown('all');
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
