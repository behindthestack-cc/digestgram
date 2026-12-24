// The comments of one post, newest first, loaded when the post is opened and then page by page.

import React, { useEffect, useState } from 'react';
import { Button, Callout, Pill, Spinner, cx, formatDateTime } from '../ui';
import { STANCES, type Stance } from '../../shared/commentNumbers';
import { countWords } from '../../shared/words';
import type { SetQuestion } from '../../shared/commentQuestions';
import type { CommentPage, CommentView, ShownBy } from '../../shared/comments';
import { commentsApi, readUntil } from './api';
import { beforeAnswer, STANCE_WORDS, whoWords } from './words';

export function CommentList({
  setId,
  postId,
  show = null,
  jumpTo = null,
  questions = [],
  onShowAll = () => {},
}: {
  setId: string;
  postId: number;
  /** Only the comments behind one number of the post. */
  show?: ShownBy | null;
  questions?: SetQuestion[];
  /** A comment to go to once the list is there. */
  jumpTo?: number | null;
  /** Asked for when an answered comment is wanted, which may be none of those shown. */
  onShowAll?: (jumpTo: number) => void;
}) {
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
  const older = (before: number) => commentsApi.page(setId, postId, before, show);
  const goTo = (msgId: number) => {
    setFound(msgId);
    requestAnimationFrame(() => document.getElementById(`c-${postId}-${msgId}`)?.scrollIntoView({ block: 'center' }));
  };
  useEffect(() => {
    void take(async () => {
      const first = await commentsApi.page(setId, postId, null, show);
      return jumpTo === null ? first : readUntil(jumpTo, first.comments, first.next, older);
    }).then(() => jumpTo !== null && goTo(jumpTo));
  }, [setId, postId, show, jumpTo]);

  const more = () =>
    take(async () => {
      const page = await older(next!);
      return { comments: [...comments!, ...page.comments], next: page.next };
    });
  const jump = async (msgId: number) => {
    if (show) return onShowAll(msgId);
    await take(() => readUntil(msgId, comments!, next, older));
    goTo(msgId);
  };

  if (!comments) return error ? <Callout tone="bad">{error}</Callout> : <Spinner />;
  return (
    <div>
      <Comments postId={postId} comments={comments} questions={questions} found={found} onJump={(msgId) => void jump(msgId)} />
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
  questions = [],
  found = null,
  onJump = () => {},
}: {
  postId: number;
  comments: CommentView[];
  questions?: SetQuestion[];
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
                  Answers {whoWords(c.replyTo.who!, true)} (not chosen):{' '}
                  <span className="break-words [overflow-wrap:anywhere]">
                    “<bdi>{c.replyTo.quote}</bdi>”
                  </span>{' '}
                  <a className="text-accent underline" href={c.replyTo.url} target="_blank" rel="noreferrer">
                    on Telegram
                  </a>
                </>
              ) : (
                <>
                  Answers{' '}
                  <a className="text-accent underline" href={c.replyTo.url} target="_blank" rel="noreferrer">
                    a comment that wasn’t read
                  </a>
                </>
              )}
            </p>
          ) : null}
          {c.stance || c.hostile !== null || c.standing === 'without' || c.own.length > 0 ? <Judgement comment={c} questions={questions} /> : null}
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

const percent = (p: number) => `${Math.round(p * 100)}%`;
const stanceName = (s: Stance) => (s === 'unrelated' ? 'no side' : s);

/** What Jev said of a comment; its probabilities only when asked for. */
function Judgement({ comment: c, questions }: { comment: CommentView; questions: SetQuestion[] }) {
  // The user's questions in the set's order; at sight only what was found and what has no answer.
  const own = questions.flatMap((q) => {
    const said = c.own.find((a) => a.id === q.id);
    return said ? [{ q, key: said.answer, value: q.values.find((v) => v.key === said.answer)?.words }] : [];
  });
  const { stance, hostile } = c.probabilities;
  const probabilities = [
    ...STANCES.filter((s) => stance?.[s] !== undefined).map((s) => `${stanceName(s)} ${percent(stance![s]!)}`),
    ...(hostile === undefined ? [] : [`hostile ${percent(hostile)}`]),
  ];
  return (
    <details className="mt-1 text-[12.5px]">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1.5">
        {c.stance ? <Pill>{STANCE_WORDS[c.stance]}</Pill> : null}
        {c.hostile ? <Pill tone="bad">Hostile or hateful</Pill> : null}
        {!c.stance && !c.hostile && c.hostile !== null ? <span className="text-muted">Not hostile</span> : null}
        {c.standing === 'without' ? <span className="text-warn">No answer from Jev</span> : null}
        {own.map(({ q, key, value }) =>
          key === null ? (
            <span key={q.id} className="text-warn [overflow-wrap:anywhere]">
              No answer to <bdi>{q.words}</bdi>
            </span>
          ) : key === 'no' || key === 'none' ? null : (
            <Pill key={q.id} wrap>
              <bdi className="min-w-0">{key === 'yes' ? q.words : value}</bdi>
            </Pill>
          ),
        )}
        {!c.stance && c.hostile === null && c.standing !== 'without' && own.every((o) => o.key === 'no' || o.key === 'none') ? (
          <span className="text-muted">Jev’s answers</span>
        ) : null}
      </summary>
      {own.map(({ q, key, value }) => (
        <p key={q.id} className="mt-0.5 text-muted [overflow-wrap:anywhere]">
          <bdi>{q.words}</bdi>
          {beforeAnswer(q.words)}
          {key === null ? 'no answer' : <bdi>{value}</bdi>}
        </p>
      ))}
      {c.leaned ? <p className="mt-0.5 text-muted">Jev leaned to: {stanceName(c.leaned)}</p> : null}
      {probabilities.length ? <p className="mt-0.5 text-muted">Jev’s probabilities: {probabilities.join(', ')}</p> : null}
    </details>
  );
}
