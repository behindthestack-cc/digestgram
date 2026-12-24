// The comments of one post, newest first, loaded when the post is opened and then page by page.

import React, { useEffect, useState } from 'react';
import { Button, Callout, Spinner, cx, formatDateTime } from '../ui';
import { countWords } from '../../shared/words';
import type { CommentPage, CommentView } from '../../shared/comments';
import { commentsApi, readUntil } from './api';
import { whoWords } from './words';

export function CommentList({ setId, postId }: { setId: string; postId: number }) {
  const [comments, setComments] = useState<CommentView[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The comment that was jumped to. */
  const [found, setFound] = useState<number | null>(null);

  const take = async (read: () => Promise<CommentPage>) => {
    setBusy(true);
    setError(null);
    try {
      const page = await read();
      setComments(page.comments);
      setNext(page.next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => void take(() => commentsApi.page(setId, postId, null)), [setId, postId]);

  const older = (before: number) => commentsApi.page(setId, postId, before);
  const more = () =>
    take(async () => {
      const page = await older(next!);
      return { comments: [...comments!, ...page.comments], next: page.next };
    });
  const jump = async (msgId: number) => {
    await take(() => readUntil(msgId, comments!, next, older));
    setFound(msgId);
    requestAnimationFrame(() => document.getElementById(`c-${postId}-${msgId}`)?.scrollIntoView({ block: 'center' }));
  };

  if (!comments) return error ? <Callout tone="bad">{error}</Callout> : <Spinner />;
  return (
    <div>
      <Comments postId={postId} comments={comments} found={found} onJump={(msgId) => void jump(msgId)} />
      {error ? <Callout tone="bad">{error}</Callout> : null}
      {next !== null ? (
        <Button size="sm" className="mt-2" onClick={() => void more()} loading={busy}>
          Show older comments
        </Button>
      ) : null}
    </div>
  );
}

export function Comments({
  postId,
  comments,
  found = null,
  onJump = () => {},
}: {
  postId: number;
  comments: CommentView[];
  found?: number | null;
  onJump?: (msgId: number) => void;
}) {
  return (
    <ul className="divide-y divide-rule">
      {comments.map((c) => (
        <li key={c.msgId} id={`c-${postId}-${c.msgId}`} className={cx('py-3', found === c.msgId && 'rounded-md bg-accent-soft px-2')}>
          <p className="flex flex-wrap items-baseline gap-x-2 text-[12.5px] text-muted">
            <span className="font-semibold text-ink">{whoWords(c.who)}</span>
            <span>{formatDateTime(new Date(c.date * 1000).toISOString())}</span>
            {c.reactions > 0 ? <span>{countWords(c.reactions, 'reaction')}</span> : null}
            {c.replies > 0 ? <span>{countWords(c.replies, 'answer')}</span> : null}
            <a className="text-accent underline" href={c.url} target="_blank" rel="noreferrer">
              on Telegram
            </a>
          </p>
          {c.replyTo ? (
            <p className="mt-0.5 text-[12.5px] text-muted">
              {c.replyTo.read ? (
                <button type="button" className="cursor-pointer text-accent underline" onClick={() => onJump(c.replyTo!.msgId)}>
                  Answers {whoWords(c.replyTo.who!, true)}
                </button>
              ) : c.replyTo.quote !== null ? (
                <>
                  Answers {whoWords(c.replyTo.who!, true)}, which was not chosen:{' '}
                  <span className="break-words [overflow-wrap:anywhere]">
                    “<bdi>{c.replyTo.quote}</bdi>”
                  </span>{' '}
                  <a className="text-accent underline" href={c.replyTo.url} target="_blank" rel="noreferrer">
                    on Telegram
                  </a>
                </>
              ) : (
                <>
                  Answers a comment that wasn’t read (
                  <a className="text-accent underline" href={c.replyTo.url} target="_blank" rel="noreferrer">
                    on Telegram
                  </a>
                  )
                </>
              )}
            </p>
          ) : null}
          {c.text ? (
            <p dir="auto" className="mt-1 text-[14px] leading-relaxed break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
              {c.text}
            </p>
          ) : (
            <p className="mt-1 text-[13px] text-muted italic">No text.</p>
          )}
        </li>
      ))}
    </ul>
  );
}
