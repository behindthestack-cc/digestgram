// The posts of a run, stage by stage: the first 200, with the way to the rest.

import React from 'react';
import { Filter } from 'lucide-react';
import { Card, Pill, Select, Spinner, formatNumber } from '../ui';
import { JevPill } from '../JevPill';
import { PostRow } from '../posts/PostRow';
import { CountsNote, countsMissing } from '../PostCounts';
import { reasonWords } from '../../shared/reasons';
import type { PostRecord } from '../../shared/types';
import { modelTextDirection } from '../../shared/textDirection';

export type PostsStage = 'all' | 'prefilter' | 'jev' | 'llm';

/** How many are shown here; the selection's page has them all. */
const SHOWN = 200;

export function RunPosts({
  posts,
  stage,
  onStage,
  selectionId,
  onCriteria = false,
  readers = false,
}: {
  posts: PostRecord[] | null;
  stage: PostsStage;
  onStage: (stage: PostsStage) => void;
  selectionId: string | null;
  /** The run had a walk topic of its own, and these are the answers to the criteria. */
  onCriteria?: boolean;
  /** The run's digest was written with readers, which drop nothing. */
  readers?: boolean;
}) {
  const withoutCounts = countsMissing(posts ?? []);
  return (
    <Card>
      <div className="space-y-2 border-b border-rule px-5 py-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-ink">Posts</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              Inspect what each stage decided.{onCriteria ? ' Jev’s verdicts are those on your criteria.' : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 shrink-0 text-muted" />
            <Select value={stage} onChange={(e) => onStage(e.target.value as PostsStage)} className="w-full sm:w-56">
              <option value="all">all posts</option>
              <option value="prefilter">survived the prefilter</option>
              <option value="jev">kept by Jev</option>
              <option value="llm">{readers ? 'given a gist for the digest' : 'kept by the filter model'}</option>
            </Select>
          </div>
        </div>
      </div>
      {posts && posts.length > SHOWN ? (
        <p className="border-b border-rule px-5 py-2 text-[12.5px] text-muted">
          The first {SHOWN} of {formatNumber(posts.length)} posts.
          {selectionId ? (
            <>
              {' '}
              <a className="text-accent underline" href={`#/selection/${selectionId}`}>
                All of them, with search, are on the selection’s page.
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {posts === null ? (
        <div className="p-8">
          <Spinner />
        </div>
      ) : posts.length === 0 ? (
        <p className="px-5 py-8 text-center text-[13px] text-muted">No posts at this stage.</p>
      ) : (
        <div className="divide-y divide-rule">
          <CountsNote posts={posts} />
          {posts.slice(0, SHOWN).map((p) => (
            <PostRow
              key={`${p.channelTgId}:${p.msgId}`}
              post={{ ...p, channelTitle: p.channelTitle ?? p.channelTgId }}
              withoutCounts={withoutCounts}
              pills={
                <>
                  {p.prefilter === 'drop' ? <Pill tone="bad" wrap>prefilter: {reasonWords(p.prefilterReason ?? '')}</Pill> : null}
                  {p.jev ? <JevPill verdict={p.jev} /> : null}
                  {p.llm ? (
                    <Pill tone={p.llm.keep ? 'accent' : 'neutral'} wrap>
                      {readers ? 'importance' : `llm ${p.llm.keep ? 'keep' : 'drop'} ·`} {p.llm.importance}/5
                      {p.llm.topic ? ` · ${p.llm.topic}` : ''}
                    </Pill>
                  ) : null}
                </>
              }
            >
              {p.llm?.gist ? (
                <p className="mt-1.5 text-[13px] text-accent">
                  gist: <bdi dir={modelTextDirection(p.llm.gist)}>{p.llm.gist}</bdi>
                </p>
              ) : null}
            </PostRow>
          ))}
        </div>
      )}
    </Card>
  );
}
