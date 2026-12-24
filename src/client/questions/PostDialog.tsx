// A finding opened: the stored text of its post, whole, with the quote marked in it, and where the
// answer names the finding. Text of a post and of a model is shown as text.

import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Button, Callout, Pill, Spinner, formatDateTime, formatDay, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { DayMarkLong } from './DayMarkText';
import type { AnalysisView, FindingPost, FindingView } from '../../shared/questions';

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
      <p dir="auto" className="rounded-md border border-rule bg-[#faf8f4] p-3 text-[14px] break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
        {marked ? (
          <>
            {post.text.slice(0, f.quoteStart!)}
            <mark>{post.text.slice(f.quoteStart!, f.quoteEnd!)}</mark>
            {post.text.slice(f.quoteEnd!)}
          </>
        ) : (
          post.text
        )}
      </p>
      <p className="text-muted">This text stays here also if the post is deleted on Telegram.</p>
      {marked ? null : (
        <p className="break-words [overflow-wrap:anywhere]">
          The quote isn’t in this text: “<bdi>{f.quote}</bdi>”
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
                <button type="button" dir="auto" className="cursor-pointer text-start text-accent underline" onClick={() => onGo(x.id)}>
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
