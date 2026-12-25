// What code counted from the verified findings: the same numbers the reconciler was given.

import React from 'react';
import { Card, CardHeader, formatDay, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import type { UnifiedName } from '../../shared/answers';
import { countableFindings, countFindings, countNames, type Count, type Countable } from '../../shared/findingCounts';
import {
  commentFindings,
  countCommentColumns,
  countCommentDays,
  countCommentNames,
  postFindings,
  tallyComments,
  type CommentCount,
  type CountableComment,
} from '../../shared/commentFindingCounts';
import type { AnalysisComments, Column, FindingView } from '../../shared/questions';
import { hasShares, sidesSentence } from '../../shared/analysisWords';
import type { SideCounts } from '../../shared/commentSide';
import { SHARE_IS_A_HINT } from '../../shared/commentReliability';
import { modelTextDirection, type Direction } from '../../shared/textDirection';

/** Posts and channels are named only where they aren't the number of findings. */
function words({ findings, posts, channels }: Partial<Count> & { findings: number }): string {
  return [
    countWords(findings, 'finding'),
    posts !== undefined && posts !== findings ? countWords(posts, 'post') : null,
    channels !== undefined && channels !== findings ? countWords(channels, 'channel') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function Rows({ title, rows }: { title: string; rows: { key: string; label: string; count: string; dir?: Direction }[] }) {
  return (
    <div>
      <h3 className="text-[11px] font-semibold tracking-wide text-muted uppercase">
        <bdi>{title}</bdi>
      </h3>
      <dl className="mt-1 space-y-0.5 text-[13px]">
        {rows.map((r) => (
          <div key={r.key} className="flex flex-wrap justify-between gap-x-3">
            <dt className="min-w-0 break-words text-ink [overflow-wrap:anywhere]">
              <bdi dir={r.dir}>{r.label}</bdi>
            </dt>
            <dd>{r.count}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

type DirOf = (column: string, value: string) => Direction | undefined;

/** How many names are shown before the rest is folded away. */
const SHOWN_NAMES = 10;

export function Counts({
  columns,
  findings,
  names = [],
  language,
  withComments,
  comments: asked,
}: {
  columns: Column[];
  findings: FindingView[];
  names?: UnifiedName[];
  /** That of free text values, where it is known. */
  language?: string;
  /** Comments were read too: then it is said also where none of them, or none of the posts, gave a finding. */
  withComments?: boolean;
  /** Of a question that read comments: which were read and where they stand. */
  comments?: AnalysisComments;
}) {
  const countable = countableFindings(findings);
  // A value of a fixed list is the user's own word; one of free text is the model's.
  const dirOf: DirOf = (column, value) => (columns.find((c) => c.name === column)?.type === 'text' ? modelTextDirection(value, language) : undefined);
  const sides = asked && asked.read > 0 ? asked.sides : undefined;
  if (countable.length === 0 && !sides) return null;
  const judged = sides !== undefined && sides.none < asked!.read;
  const comments = withComments ?? findings.some((f) => f.comment);
  const ofComments = commentFindings(countable);
  const all = tallyComments(ofComments);
  const posts = postFindings(countable);
  return (
    <Card>
      <CardHeader
        title="Counts"
        subtitle={
          judged
            ? 'Counted from the verified findings, but for how the comments stand to their posts: that is counted from all that were read.'
            : 'Counted from the verified findings, not by a model.'
        }
      />
      <div className="space-y-4 p-5">
        {posts.length > 0 ? (
          <>
            {comments ? <h3 className="font-semibold">In posts</h3> : null}
            <PostCounts columns={columns} findings={posts} names={names} dirOf={dirOf} />
          </>
        ) : withComments ? (
          <h3 className="font-semibold">In posts: no verified finding</h3>
        ) : null}
        {ofComments.length > 0 ? (
          <h3 className="font-semibold">In comments: {countWords(all.comments, 'comment')} under {countWords(all.posts, 'post')} with a verified finding</h3>
        ) : withComments ? (
          <h3 className="font-semibold">In comments: no verified finding</h3>
        ) : null}
        {sides ? <Sides comments={asked!} sides={sides} judged={judged} /> : null}
        {ofComments.length > 0 ? <CommentCounts columns={columns} findings={ofComments} names={names} of={all.comments} dirOf={dirOf} /> : null}
      </div>
    </Card>
  );
}

function PostCounts({ columns, findings, names, dirOf }: { columns: Column[]; findings: Countable[]; names: UnifiedName[]; dirOf: DirOf }) {
  const counts = countFindings(findings, columns);
  const perName = countNames(findings, columns, names);
  return (
    <>
      <ColumnCounts columns={counts.columns} words={words} dirOf={dirOf} />
      <NameRows names={perName} words={words} dirOf={dirOf} />
      <details>
        <summary className="cursor-pointer text-[13px] text-accent">By channel and by day</summary>
        <div className="mt-3 grid gap-5 sm:grid-cols-2">
          <Rows title="Channel" rows={counts.channels.map((c) => ({ key: c.channelId, label: c.channel, count: words(c) }))} />
          <Rows title="Day (UTC)" rows={counts.days.map((d) => ({ key: d.day, label: dayWords(d.day), count: words(d) }))} />
        </div>
      </details>
    </>
  );
}

/** For and against the posts, of all comments that were read, with how to read it once. */
function Sides({ comments, sides, judged }: { comments: AnalysisComments; sides: SideCounts; judged: boolean }) {
  return (
    <div className="space-y-1">
      <p className="text-[14px] text-ink">{sidesSentence(sides, comments.read)}</p>
      <p className="text-[12.5px] text-muted">
        {hasShares(sides) ? `${SHARE_IS_A_HINT} ` : ''}
        {comments.deleted || !judged ? null : (
          <a className="text-accent underline" href={`#/comments/${comments.setId}`}>
            How to read these numbers
          </a>
        )}
      </p>
    </div>
  );
}

/** What commenters said, counted in comments and the posts they stand under: no channel said it. */
function CommentCounts({ columns, findings, names, of, dirOf }: { columns: Column[]; findings: CountableComment[]; names: UnifiedName[]; of: number; dirOf: DirOf }) {
  const days = countCommentDays(findings);
  const perColumn = countCommentColumns(findings, columns);
  const perName = countCommentNames(findings, columns, names);
  // A comment with two findings can have two values, and counts under each.
  const twice = [...perColumn, ...perName].some((c) => c.values.reduce((n, v) => n + v.comments, 0) > of);
  return (
    <>
      <ColumnCounts columns={perColumn} words={commentWords} dirOf={dirOf} />
      <NameRows names={perName} words={commentWords} dirOf={dirOf} />
      {twice ? <p className="text-[12.5px] text-muted">A comment with two findings can count twice.</p> : null}
      {days.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-[13px] text-accent">Comments by day</summary>
          <div className="mt-3 grid gap-5 sm:grid-cols-2">
            <Rows title="Day (UTC)" rows={days.map((d) => ({ key: d.day, label: dayWords(d.day), count: commentWords(d) }))} />
          </div>
        </details>
      ) : null}
    </>
  );
}

const commentWords = ({ comments, posts }: CommentCount): string =>
  comments === 0 ? countWords(0, 'comment') : `${countWords(comments, 'comment')} · ${countWords(posts, 'post')}`;

const dayWords = (day: string): string => formatDay(Date.parse(`${day}T12:00:00Z`) / 1000);

function ColumnCounts<C>({ columns, words, dirOf }: { columns: { name: string; values: ({ value: string } & C)[] }[]; words: (count: C) => string; dirOf: DirOf }) {
  if (columns.length === 0) return null;
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {columns.map((c) => (
        <Rows key={c.name} title={c.name} rows={c.values.map((v) => ({ key: v.value, label: v.value, count: words(v), dir: dirOf(c.name, v.value) }))} />
      ))}
    </div>
  );
}

function NameRows<C>({ names, words, dirOf }: { names: { name: string; values: ({ value: string } & C)[] }[]; words: (count: C) => string; dirOf: DirOf }) {
  const rows = (column: string, values: ({ value: string } & C)[]) => values.map((v) => ({ key: v.value, label: v.value, count: words(v), dir: dirOf(column, v.value) }));
  return (
    <>
      {names.map((c) => (
        <div key={c.name}>
          <Rows title={`${c.name}, spellings put together by the model`} rows={rows(c.name, c.values.slice(0, SHOWN_NAMES))} />
          {c.values.length > SHOWN_NAMES ? (
            <details className="mt-1">
              <summary className="cursor-pointer text-[13px] text-accent">{formatNumber(c.values.length - SHOWN_NAMES)} more names</summary>
              <Rows title={c.name} rows={rows(c.name, c.values.slice(SHOWN_NAMES))} />
            </details>
          ) : null}
        </div>
      ))}
    </>
  );
}
