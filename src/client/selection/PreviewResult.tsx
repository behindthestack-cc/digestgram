// What the settings would keep: the counts, the difference, and the posts near the line.

import React from 'react';
import { Card, CardHeader, Spinner, formatDay, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { Excerpt } from '../posts/Excerpt';
import { kindWords, reasonWords } from '../../shared/reasons';
import { hasManyWithoutAnswer } from '../../shared/warnings';
import type { Movable, PreviewPost, SelectionPreview } from '../../shared/newSelection';

export function PreviewCounts({
  preview: p,
  fromName,
  fromParts,
  stale,
  onAskAgain,
}: {
  preview: SelectionPreview;
  fromName: string;
  fromParts?: boolean;
  stale: boolean;
  onAskAgain?: () => void;
}) {
  const manyUnanswered = hasManyWithoutAnswer({ ...p.posts, read: p.posts.total, droppedByPrefilter: p.posts.droppedByPrefilter ?? 0 });
  return (
    <Card>
      <CardHeader title="What it would keep" action={stale ? <Spinner /> : null} />
      <div className="space-y-2 p-5" aria-live="polite">
        <p className="text-[15px] text-ink">
          <span className="text-[22px] font-semibold tabular-nums">{formatNumber(p.posts.kept)}</span> of{' '}
          {countWords(p.posts.total, 'post')}, from {formatNumber(p.channels.kept)} of {countWords(p.channels.total, 'channel')}
        </p>
        {p.rules && p.rules.wouldAsk > 0 ? (
          <p className="text-[13px] text-muted">
            {countWords(p.rules.wouldAsk, 'more post')} would be asked, so the number kept can grow.
          </p>
        ) : null}
        {fromParts ? null : (
          <p className="text-[13px] break-words text-muted">
            Compared with “<span dir="auto">{fromName}</span>” ({countWords(p.before.posts, 'post')}):{' '}
            {p.added === 0 && p.removed === 0
              ? 'the same posts.'
              : `${formatNumber(p.added)} more, ${formatNumber(p.removed)} fewer.`}
          </p>
        )}
        {/* Where they are many, the warning below says it. */}
        {p.posts.withoutAnswer > 0 && !manyUnanswered ? (
          <p className="text-[13px] text-warn">
            {countWords(p.posts.withoutAnswer, 'post has', 'posts have')} no answer from Jev. They are not drops, and no threshold keeps them.{' '}
            {onAskAgain ? (
              <button type="button" className="cursor-pointer text-accent underline" onClick={onAskAgain}>
                Ask again
              </button>
            ) : null}
          </p>
        ) : null}
        <details>
          <summary className="cursor-pointer text-[13px] font-medium text-accent">Channel by channel</summary>
          <ul className="mt-2 divide-y divide-rule">
            {p.channels.perChannel.map((c) => (
              <li key={c.tgId} className="flex items-baseline justify-between gap-3 py-1.5 text-[13px]">
                <span className="min-w-0 break-words text-ink" dir="auto">
                  {c.title}
                </span>
                <span className="shrink-0 text-muted tabular-nums">
                  {formatNumber(c.kept)} {fromParts ? null : <span className="text-[12px]">(was {formatNumber(c.before)})</span>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </Card>
  );
}

/** On a phone the counts are below the thresholds, so the result also stays in sight at the bottom while one is moved. */
export function PreviewLine({ preview: p, fromParts, stale }: { preview: SelectionPreview; fromParts?: boolean; stale: boolean }) {
  return (
    <p aria-hidden className="sticky bottom-0 -mx-1 rounded-t-lg border border-rule bg-card px-4 py-2.5 text-[13px] text-ink shadow-md sm:hidden">
      <span className="font-semibold tabular-nums">{formatNumber(p.posts.kept)}</span> of {countWords(p.posts.total, 'post')} kept
      <span className="text-muted">
        {' '}
        {stale ? ' · counting again…' : fromParts ? '' : ` · ${formatNumber(p.added)} more, ${formatNumber(p.removed)} fewer`}
      </span>
    </p>
  );
}

const KIND_NAMES = { promotion: 'promotions', off_topic: 'off-topic posts' } as const;

export function NearTheLine({ preview, moved }: { preview: SelectionPreview; moved: Movable }) {
  const { above, below } = preview.examples;
  const kind = moved === 'promotion' || moved === 'off_topic' ? KIND_NAMES[moved] : null;
  return (
    <Card>
      <CardHeader
        title="Posts near the line"
        subtitle={
          kind
            ? `The ${kind} that pass both thresholds, so that only this switch decides about them.`
            : `The posts that the ${moved === 'minSignal' ? 'signal' : 'relevance'} threshold decides about, nearest to it first.`
        }
      />
      <Side title={kind ? `Kept ${kind}` : 'Just above the line (kept)'} posts={above} />
      <Side title={kind ? `Dropped ${kind}` : 'Just below the line (dropped)'} posts={below} />
    </Card>
  );
}

function Side({ title, posts }: { title: string; posts: PreviewPost[] }) {
  return (
    <section className="border-b border-rule last:border-b-0">
      <h3 className="bg-[#f7f5ef] px-5 py-2 text-[12px] font-semibold tracking-wide text-muted uppercase">{title}</h3>
      {posts.length === 0 ? (
        <p className="px-5 py-3 text-[13px] text-muted">None.</p>
      ) : (
        <div className="divide-y divide-rule">
          {posts.map((post) => (
            <article key={post.url} className="px-5 py-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                <span className="font-medium break-words text-ink" dir="auto">
                  {post.channel}
                </span>
                <a className="hover:text-accent" href={post.url} target="_blank" rel="noreferrer">
                  open ↗
                </a>
                <span>{formatDay(post.date)}</span>
                <span className="tabular-nums">
                  {[`relevance ${post.relevance.toFixed(2)}`, `signal ${post.signal.toFixed(2)}`, kindWords(post.kind, post.reason)].filter(Boolean).join(' · ')}
                </span>
                {post.reason ? <span>{reasonWords(post.reason)}</span> : null}
              </div>
              <Excerpt text={post.text} />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
