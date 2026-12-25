// A finding opened: the stored text of its post, whole, with the quote marked in it, and where the
// answer names the finding. Text of a post and of a model is shown as text.

import React, { useEffect, useRef, useState } from 'react';
import { SIDE_HINT, sideWords, type Side } from '../../shared/commentSide';
import { api } from '../api';
import { Button, Callout, Pill, Spinner, formatDateTime, formatDay, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { DayMarkLong } from './DayMarkText';
import type { AnalysisView, CommentWriter, FindingPost, FindingView } from '../../shared/questions';
import { COMMENTS_DELETED } from '../../shared/analysisWords';
import { modelTextDirection } from '../../shared/textDirection';

const TEXT = 'rounded-md border border-rule bg-[#faf8f4] p-3 text-[14px] break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]';

/** The comment a finding is from, after the comment it answers. Only here is a commenter given a number. */
function CommentUnderPost({
  comment: c,
  quote,
  side,
  marking,
}: {
  comment: NonNullable<FindingPost['comment']>;
  quote: string;
  /** As the finding keeps it: what stays of a deleted comment besides the quote. */
  side?: Side;
  marking: (text: string) => React.ReactNode;
}) {
  if ('deleted' in c) {
    return (
      <div className="space-y-1 break-words [overflow-wrap:anywhere]">
        <p>{COMMENTS_DELETED}</p>
        <p>
          The quote: “<bdi>{quote}</bdi>”
        </p>
        {side ? <p className="text-muted">{sideLine(side)}</p> : null}
      </div>
    );
  }
  const answered = c.answers;
  return (
    <div className="space-y-3 border-s-2 border-rule ps-3">
      {answered === 'not_read' ? <p className="text-muted">It answers a comment that wasn’t read.</p> : null}
      {answered === 'no_words' ? <p className="text-muted">It answers a comment without words.</p> : null}
      {answered && typeof answered === 'object' ? (
        <div className="space-y-1">
          <p className="text-muted">{whoWords(answered)} wrote:</p>
          <p dir="auto" className={TEXT}>
            {answered.text}
          </p>
        </div>
      ) : null}
      <div className="space-y-1">
        <p className="text-muted">
          <span className="font-medium text-ink">{whoWords(c)}</span>
          {answered && typeof answered === 'object' ? ' answered' : ' wrote'} on {formatDay(c.date)}:
        </p>
        <p dir="auto" className={TEXT}>
          {marking(c.text)}
        </p>
        <p className="text-muted">{sideLine(c.side)}</p>
        <a className="text-accent underline" href={c.url} target="_blank" rel="noreferrer">
          Open the comment in Telegram
        </a>
      </div>
    </div>
  );
}

const sideLine = (side: Side | undefined) => `The comment: ${sideWords(side)}.${side && side !== 'none' ? ` ${SIDE_HINT}` : ''}`;

const whoWords = ({ by, commenter }: CommentWriter): string =>
  by === 'commenter' ? `Commenter ${commenter}` : { channel: 'The channel', admin: 'An admin', bot: 'A bot' }[by];

export function PostBody({
  analysis: a,
  finding: f,
  post,
  onGo,
}: {
  analysis: AnalysisView;
  finding: FindingView;
  post: FindingPost;
  /** Closes the dialog and goes to the element of the answer with this id. */
  onGo: (elementId: string) => void;
}) {
  // Places are stored only for words that are in the post, also where the finding is unverified.
  const marked = f.quoteStart !== null && f.quoteEnd !== null;
  // The places are in the comment's text where the finding is of a comment.
  const comment = post.comment;
  const marking = (text: string) =>
    marked ? (
      <>
        {text.slice(0, f.quoteStart!)}
        <mark>{text.slice(f.quoteStart!, f.quoteEnd!)}</mark>
        {text.slice(f.quoteEnd!)}
      </>
    ) : (
      text
    );
  const groups = (a.answer?.groups ?? []).flatMap((g, i) => (g.findings.length > 1 && g.findings.includes(f.number) ? [{ text: g.text, id: `group-${i}` }] : []));
  const statements = (a.answer?.sections ?? []).flatMap((section, s) =>
    section.statements.flatMap((statement, i) => (statement.findings.includes(f.number) ? [{ text: statement.text, id: `statement-${s}-${i}` }] : [])),
  );
  const said = f.values.flatMap((v, i) => (v.said ? [{ column: a.columns[i]?.name ?? '', said: v.said }] : []));
  return (
    <div className="space-y-4 text-[13px] leading-relaxed">
      <div className="text-muted">
        <p className="text-ink">
          <bdi className="font-medium">{post.channel}</bdi>
        </p>
        <p dir="auto">
          Posted {formatDay(post.date)} · {countWords(post.views, 'view')}
        </p>
        <p dir="auto">Read from Telegram on {formatDateTime(post.capturedAt)}</p>
        <a className="text-accent underline" href={post.url} target="_blank" rel="noreferrer">
          Open in Telegram
        </a>
      </div>
      {f.verified ? null : <Pill tone="warn">unverified</Pill>}
      {f.excluded ? <Pill>excluded</Pill> : null}
      <p dir="auto" className={TEXT}>
        {comment ? post.text : marking(post.text)}
      </p>
      <p className="text-muted">This text stays here also if the post is deleted on Telegram.</p>
      {comment ? <CommentUnderPost comment={comment} quote={f.quote} side={f.commentSide} marking={marking} /> : null}
      {marked || (comment && 'deleted' in comment) ? null : (
        <p className="break-words [overflow-wrap:anywhere]">
          {f.reason === 'no_such_comment' ? 'The reader said this is from a comment, but not from one it was given' : `The quote isn’t in this ${comment ? 'comment' : 'text'}`}: “<bdi>{f.quote}</bdi>”
        </p>
      )}
      {f.readerQuote === null ? null : (
        <p className="break-words [overflow-wrap:anywhere]">
          {f.verified ? 'Wording corrected' : 'The reader changed the wording, so its answers may rest on the wrong words'}: the reader had written “<bdi>{f.readerQuote}</bdi>”.
        </p>
      )}
      {f.dayMarks?.map((m) => (
        <p key={m.column} className="break-words [overflow-wrap:anywhere]">
          For <bdi>{a.columns[m.column]?.name ?? ''}</bdi>: <DayMarkLong mark={m} />
        </p>
      ))}
      {said.map((s) => (
        <p key={s.column} className="break-words [overflow-wrap:anywhere]">
          For <bdi>{s.column}</bdi> the model said “<bdi>{s.said}</bdi>”, which isn’t in the list.
        </p>
      ))}
      {groups.length + statements.length > 0 ? (
        <div className="space-y-2 border-t border-rule pt-3">
          <h3 className="font-semibold">In the answer</h3>
          <ul className="space-y-1">
            {[...groups.map((g) => ({ ...g, kind: 'Group' })), ...statements.map((s) => ({ ...s, kind: 'Statement' }))].map((x) => (
              <li key={x.id} className="break-words [overflow-wrap:anywhere]">
                <span className="text-muted">{x.kind}: </span>
                <button type="button" dir={modelTextDirection(x.text, a.language)} className="cursor-pointer text-start text-accent underline" onClick={() => onGo(x.id)}>
                  {x.text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function PostDialog({ analysis, finding, idPrefix, onClose }: { analysis: AnalysisView; finding: FindingView; idPrefix: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [post, setPost] = useState<FindingPost | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
    api.findingPost(analysis.id, finding.number).then(
      (r) => setPost(r.post),
      (err) => setError((err as Error).message),
    );
  }, [analysis.id, finding.number]);

  const go = (elementId: string) => {
    ref.current?.close();
    document.getElementById(`${idPrefix}${elementId}`)?.scrollIntoView({ block: 'center' });
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={`Finding ${formatNumber(finding.number)}`}
      className="m-auto max-h-[85vh] w-[min(40rem,calc(100vw-1.5rem))] overflow-y-auto rounded-lg border border-rule bg-card p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="space-y-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">Finding #{finding.number}</h2>
          <Button size="sm" onClick={() => ref.current?.close()} autoFocus>
            Close
          </Button>
        </div>
        {error ? <Callout tone="bad">{error}</Callout> : post ? <PostBody analysis={analysis} finding={finding} post={post} onGo={go} /> : <Spinner />}
      </div>
    </dialog>
  );
}
