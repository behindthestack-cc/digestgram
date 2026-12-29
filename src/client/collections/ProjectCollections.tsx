// What a project holds: runs that are going, its collections with their selections and digests, and every run.

import React from 'react';
import { SeedLine } from '../seeds/SeedLine';
import { nameSeeds } from '../seeds/nameSeeds';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { Button, Card, CardHeader, Pill, formatDateTime, formatDuration, formatNumber } from '../ui';
import { RunStatus } from '../runs/RunStatus';
import { deletedLabel } from '../runs/RunResults';
import { PART_STATE_WORDS, collectionName } from '../names';
import { MERGED_OF_INCOMPLETE } from '../../shared/warnings';
import { DigestRow, SelectionRow } from './SelectionRow';
import type { ProjectCollections } from '../../shared/collections';
import { byLine } from '../refresh/lines';
import type { RunSummary } from '../../shared/types';
import { countWords } from '../../shared/words';
import { priceWords } from '../../shared/subscription';

/** How many collections are shown before the rest is asked for. */
const FIRST = 10;

/** A walk that read nothing has nothing to show here; its run stays in the list of runs. */
export const shownCollections = (data: ProjectCollections) =>
  data.collections.filter((c) => c.posts > 0 || c.selections.some((s) => s.digests.length > 0));

/** Those that can be a part of a merged collection: with posts, and not still being made. */
export const mergeable = (collections: ProjectCollections['collections']) => collections.filter((c) => c.posts > 0 && c.status !== 'being_made');

export function ProjectCollectionsView({
  runs,
  data,
  onRefresh,
  onMerge,
}: {
  runs: RunSummary[];
  data: ProjectCollections;
  onRefresh?: () => void;
  onMerge?: () => void;
}) {
  const [all, setAll] = React.useState(false);
  const going = runs.filter((r) => r.status === 'running');
  const shown = shownCollections(data);
  const empty = data.collections.filter((c) => c.status !== 'being_made' && !shown.includes(c)).length;
  const orphans = data.digestsWithoutSelection;
  // Of all that are listed, also those not shown yet, so that no line changes with "Show all".
  const seedLines = new Map(nameSeeds(shown.map((c) => c.seeds)).map((naming, i) => [shown[i]!.id, naming]));
  return (
    <>
      {going.length > 0 ? (
        <Card>
          <CardHeader title="Running now" />
          <div className="divide-y divide-rule">
            {going.map((r) => (
              <RunRow key={r.id} run={r} />
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Collections"
          subtitle="A collection is the posts of one reading of channels, or several of those merged. Each selection filters it; digests are written from a selection and questions asked of it."
          action={
            onRefresh ? (
              <Button size="sm" variant="ghost" onClick={onRefresh} icon={<RefreshCw className="h-3.5 w-3.5" />}>
                Reload
              </Button>
            ) : null
          }
        />
        {shown.length === 0 ? (
          <p className="px-5 py-8 text-center text-[13px] text-muted">
            {runs.some((r) => r.deleted?.includes('collection'))
              ? 'The collections of this project were deleted. "Run now" makes a new one.'
              : 'No collections yet. "Run now" makes the first one.'}
          </p>
        ) : (
          <div className="divide-y divide-rule">
            {byLine(shown).slice(0, all ? undefined : FIRST).map(({ collection: c, inLine }) => (
              <section key={c.id} className={inLine ? 'border-l-4 border-l-accent/40' : undefined}>
                <a href={`#/collection/${c.id}`} className="flex items-center justify-between gap-4 bg-[#f7f5ef] px-5 py-3 hover:text-accent">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-ink">
                      <span className="min-w-0 break-words" dir="auto">
                        {collectionName(c)}
                      </span>
                      {c.status !== 'finished' ? <Pill tone="warn">{PART_STATE_WORDS[c.status]}</Pill> : null}
                      {c.refreshOf ? <Pill tone="accent">refresh</Pill> : null}
                    </span>
                    <span className="block text-[12.5px] text-muted">
                      {countWords(c.posts, 'post')} · {countWords(c.channelCount, 'channel')} reached
                    </span>
                    <SeedLine naming={seedLines.get(c.id)} />
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted" />
                </a>
                {c.mergedOf && c.status === 'incomplete' ? <p className="px-5 pt-2 text-[12.5px] text-warn">{MERGED_OF_INCOMPLETE}</p> : null}
                {c.refreshOf ? (
                  <p className="px-5 pt-2 text-[12.5px]">
                    <a className="text-accent underline" href={`#/changes/${c.refreshOf}/${c.id}`}>
                      What changed since the reading before
                    </a>
                  </p>
                ) : null}
                {c.selections.map((s) => (
                  <SelectionRow key={s.id} selection={s} incompleteCollection={c.status === 'incomplete'} />
                ))}
              </section>
            ))}
          </div>
        )}
        {onMerge && mergeable(shown).length >= 2 ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-rule px-5 py-3">
            <Button size="sm" onClick={onMerge}>
              Merge collections
            </Button>
            <span className="text-[12.5px] text-muted">Puts two or more into a new one, each post once. It costs nothing.</span>
          </div>
        ) : null}
        {!all && shown.length > FIRST ? (
          <div className="px-5 py-3">
            <Button size="sm" onClick={() => setAll(true)}>
              Show all {formatNumber(shown.length)} collections
            </Button>
          </div>
        ) : null}
        {empty > 0 ? (
          <p className="border-t border-rule px-5 py-3 text-[12.5px] text-muted">
            {countWords(empty, 'walk')} read no post, for example because {empty === 1 ? 'it' : 'they'} failed early. {empty === 1 ? 'It is' : 'They are'} under "All runs".
          </p>
        ) : null}
      </Card>

      {orphans.length > 0 ? (
        <Card>
          <CardHeader title="Digests with an unknown selection" subtitle="From old data: which selection they came from isn't known." />
          <div className="px-5 py-3">
            {orphans.map((d) => (
              <DigestRow key={d.id} digest={d} />
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <details>
          <summary className="cursor-pointer px-5 py-4 text-[15px] font-semibold text-ink">
            All runs ({formatNumber(runs.length)}) <span className="text-[13px] font-normal text-muted">the record of every job</span>
          </summary>
          <div className="divide-y divide-rule border-t border-rule">
            {runs.map((r) => (
              <RunRow key={r.id} run={r} />
            ))}
          </div>
        </details>
      </Card>
    </>
  );
}

function RunRow({ run: r }: { run: RunSummary }) {
  return (
    <a href={`#/run/${r.id}`} className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-[#f7f5ef]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <RunStatus status={r.status} />
          <span className="text-[13.5px] text-ink">{formatDateTime(r.createdAt)}</span>
          {r.digestId && !r.deleted?.includes('digest') ? <Pill tone="ok">digest</Pill> : null}
          {deletedLabel(r) ? <Pill>{deletedLabel(r)}</Pill> : null}
        </div>
        <p className="mt-1 text-[12.5px] text-muted">
          {r.kind === 'merge' ? (
            <>
              Merge of collections{r.stats.merge ? <>: <bdi>{r.stats.merge.names.join(' + ')}</bdi></> : null}
              {r.stats.merge?.posts === undefined ? '' : ` · ${countWords(r.stats.merge.posts, 'post')}`}
            </>
          ) : r.kind === 'combine' ? (
            <>
              Combination of two selections{r.stats.combine ? <>: <bdi>{r.stats.combine.names.join(', ')}</bdi></> : null}
              {r.stats.combine?.posts === undefined ? '' : ` · ${countWords(r.stats.combine.posts, 'post')}`}
            </>
          ) : r.kind === 'question' || r.kind === 'trial' ? (
            <>
              {r.kind === 'trial' ? 'Trial of a question' : 'Question about a selection'}
              {r.stats.reading ? `: ${formatNumber(r.stats.reading.postsRead)} of ${countWords(r.stats.reading.posts, 'post')} read` : ''}
            </>
          ) : r.kind === 'scope_check' ? (
            `Scope check of a ${r.stats.scopeCheckAbout === 'criteria' ? 'digest' : 'question'}`
          ) : r.kind === 'comments' ? (
            <>
              Comments under a selection
              {r.stats.comments ? `: ${countWords(r.stats.comments.read, 'comment')} under ${countWords(r.stats.comments.postsWithComments, 'post')}` : ''}
            </>
          ) : r.kind === 'digest' ? (
            <>
              Digest from a selection
              {r.status === 'done' ? `: ${countWords(r.stats.funnel.postsInDigest, 'post')}` : ''}
            </>
          ) : r.kind === 'selection' ? (
            <>
              New selection
              {r.status === 'done'
                ? `: ${formatNumber(r.stats.funnel.postsAfterJev)} of ${countWords(r.stats.funnel.postsFetched, 'post')} kept`
                : ''}
            </>
          ) : (
            <>
              {countWords(r.stats.funnel.channelsFetched, 'channel')} · {countWords(r.stats.funnel.postsFetched, 'post')} read →{' '}
              {r.stats.thenRun ? `${formatNumber(r.stats.funnel.postsAfterJev)} kept` : `${formatNumber(r.stats.funnel.postsInDigest)} in digest`}
            </>
          )}{' '}
          · {priceWords(r.stats.cost.totalUsd, r.stats.cost.subscriptionTokens)}
          {r.stats.durationMs ? ` · ${formatDuration(r.stats.durationMs)}` : ''}
        </p>
        {r.error ? <p className="mt-1 text-[12.5px] break-words text-bad">{r.error}</p> : null}
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-muted" />
    </a>
  );
}
