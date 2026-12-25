// The head of a post's reaction: its numbers, each a button that shows the comments behind it, and
// what they rest on. Posts with few comments and posts with many read the same way.

import React from 'react';
import { cx, formatNumber } from '../ui';
import { reactionParts } from '../../shared/commentNumbers';
import type { SetQuestion } from '../../shared/commentQuestions';
import { OwnNumbers } from './OwnNumbers';
import type { CommentPostView, CommentWay, ShownBy } from '../../shared/comments';
import { accountsWords, listWords, notAskedWords, partWords, restsOnWords } from './words';

export function PostReaction({
  post,
  way,
  questions,
  shown,
  onShow,
}: {
  post: CommentPostView;
  way: CommentWay;
  questions: SetQuestion[];
  shown: ShownBy | 'all' | null;
  onShow: (by: ShownBy) => void;
}) {
  const r = post.reaction;
  const button = (by: ShownBy, words: React.ReactNode, strong = by !== 'unsure' && by !== 'without') => (
    <button
      type="button"
      aria-pressed={shown === by}
      onClick={() => onShow(by)}
      className={cx('cursor-pointer text-left underline decoration-dotted underline-offset-4 hover:text-accent', strong && 'font-semibold', shown === by ? 'text-accent' : strong && 'text-ink')}
    >
      {words}
    </button>
  );
  const notAsked = notAskedWords(r);
  const parts = reactionParts(r);
  // Beside percentages, how few the ones that take a side can be; never as a share of each other.
  const counts = [`${formatNumber(r.support)} for`, `${formatNumber(r.oppose)} against`, ...(r.unsure ? [`${formatNumber(r.unsure)} unsure`] : [])].join(', ');
  const percentages = parts.some((p) => p.key !== 'hostile' && p.percent !== null);
  return (
    <div className="mt-1.5 space-y-0.5 text-[12.5px] text-muted">
      {!post.hasText && r.judged + r.without > 0 ? <p>This post has no text, so only hostility is asked.</p> : null}
      {r.judged > 0 ? (
        <>
          <p className="text-[14px]">
            {parts.map((part, i) => (
              <React.Fragment key={part.key}>
                {i > 0 ? <span className="text-muted"> · </span> : null}
                {button(part.key, partWords(part))}
              </React.Fragment>
            ))}
          </p>
          <p>
            {restsOnWords(post, r.judged, way)}
            {percentages ? `: ${counts}` : ''}
          </p>
        </>
      ) : null}
      {r.without > 0 ? <p>{button('without', `${formatNumber(r.without)} without an answer`)}</p> : null}
      {questions.map((q) => (
        <OwnNumbers key={q.id} question={q} tally={post.own.find((t) => t.id === q.id)} button={button} />
      ))}
      {r.judged > 0 && notAsked ? <p>Not asked: {notAsked}</p> : null}
      {post.fewAccounts ? (
        <p>
          {accountsWords({ accounts: post.fewAccounts.top.length, wrote: post.fewAccounts.wrote, of: post.fewAccounts.of })}
          {post.fewAccounts.top.length > 1 ? `: ${listWords(post.fewAccounts.top.map(formatNumber))}` : ''}.
        </p>
      ) : null}
    </div>
  );
}
