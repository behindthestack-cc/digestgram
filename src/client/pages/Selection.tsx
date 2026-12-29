// The page of a selection: one filtering of a collection.

import { FromChangesCard } from '../changes/FromChangesCard';
import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { Callout, Card, CardHeader, Spinner, formatNumber, formatUsd } from '../ui';
import { collectionName, selectionName } from '../names';
import { Warnings } from '../warnings/Warnings';
import { QuietGap, SelectionBadge, selectionWarnings } from '../warnings/ofSelection';
import { Rename } from '../Rename';
import { DeleteButton } from '../deletion/DeleteButton';
import { navigate } from '../navigation/route';
import { StageCountsCard } from '../collections/StageCountsCard';
import { SelectionFacts } from '../collections/SelectionFacts';
import { DigestRow } from '../collections/SelectionRow';
import { PostList } from '../posts/PostList';
import { WriteDigest } from '../digests/WriteDigest';
import { Questions } from '../questions/QuestionList';
import { CommentSetsCard } from '../comments/CommentSetsCard';
import { MadeFor } from '../scopeCheck/MadeFor';
import type { SelectionDetail } from '../../shared/collections';
import { NOTHING_ASKED, sourceSelectionId } from '../../shared/madeFrom';
import { FromFindingsCard } from '../collections/FromFindingsCard';
import { jevWasOff } from '../../shared/verdicts';
import { COMBINED_OF_INCOMPLETE, hasIncompleteSide } from '../../shared/combine';
import { CombinedCard } from '../combine/CombinedCard';
import { NoticeBox } from '../warnings/NoticeBox';
import { nearlySame, type Original } from '../../shared/combineWarnings';
import type { CombinationView } from '../../shared/combine';
import { SnapshotValue } from '../SnapshotValue';
import { fieldWords } from '../snapshotFields';
import type { FieldComparison } from '../../shared/snapshotCompare';

const sideOriginals = ({ sides }: CombinationView) =>
  sides.map((s): Original => ({ id: s.id, name: s.shortName, kept: s.kept, exists: s.exists })) as [Original, Original];

export function SelectionPage({ id }: { id: string }) {
  const [selection, setSelection] = useState<SelectionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setSelection(null);
    setError(null);
    api
      .selection(id)
      .then((r) => setSelection(r.selection))
      .catch((err) => setError(loadFailure(err)));
  }, [id]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!selection) return <Spinner />;
  const rename = async (name: string) => {
    await api.rename('selection', id, name);
    setSelection((await api.selection(id)).selection);
  };
  return <SelectionView key={selection.id} selection={selection} onRename={rename} />;
}

export function SelectionView({
  selection: s,
  onRename = async () => {},
}: {
  selection: SelectionDetail;
  onRename?: (name: string) => Promise<void>;
}) {
  const madeFrom = sourceSelectionId(s.snapshot);
  const found = s.fromFindings;
  const combined = s.combination;
  const changes = s.fromChanges;
  const unjudged = combined ? ('combined' as const) : changes ? ('changes' as const) : Boolean(found);
  const made = s.status !== 'being_made';
  // Without a kept post there would be no digest.
  const newFirst = s.digests.length > 0 || s.stages.kept === 0;
  return (
    <div className="space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${s.projectId}`}>
            {s.projectName || 'project'}
          </a>{' '}
          ·{' '}
          <a className="hover:text-accent" href={`#/collection/${s.collection.id}`}>
            collection
          </a>{' '}
          · selection
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-2.5 text-[22px] font-semibold tracking-tight text-ink">
          <Rename what="selection" name={selectionName(s)} given={s.name ?? ''} onSave={onRename} />
          <SelectionBadge selection={s} />
        </div>
        {made ? (
          <div className="mt-3 grid grid-cols-1 items-start gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {combined ? (
              <SideForms combination={combined} />
            ) : changes ? (
              <p className="text-[12.5px] text-muted">
                These posts are a group of a comparison, so there are no thresholds or criteria to change.{' '}
                {changes.deleted.earlier || changes.deleted.later ? null : (
                  <a className="text-accent underline" href={`#/changes/${changes.earlier.id}/${changes.later.id}`}>
                    Open the comparison
                  </a>
                )}
              </p>
            ) : found ? (
              <p className="text-[12.5px] text-muted">
                These posts were chosen from findings, so there are no thresholds or criteria to change.{' '}
                {s.madeFromDeleted ? (
                  'The selection the findings came from was deleted.'
                ) : (
                  <a className="text-accent underline" href={`#/selection/${found.selectionId}/new`}>
                    New selection from the one the findings came from
                  </a>
                )}
              </p>
            ) : (
              <div>
                <a
                  href={`#/selection/${s.id}/new`}
                  className={
                    newFirst
                      ? 'inline-flex rounded-md bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-[#9d3923]'
                      : 'inline-flex rounded-md border border-rule bg-card px-3.5 py-2 text-sm font-medium text-ink hover:bg-[#f3f0e9]'
                  }
                >
                  New selection
                </a>
                <p className="mt-1 text-[12.5px] text-muted">Other thresholds are free; other criteria show their cost first.</p>
              </div>
            )}
            <WriteDigest selection={s} primary={!newFirst || Boolean(combined)} />
            <div>
              <a
                href={`#/selection/${s.id}/ask`}
                className="inline-flex rounded-md border border-rule bg-card px-3.5 py-2 text-sm font-medium text-ink hover:bg-[#f3f0e9]"
              >
                Ask a question
              </a>
              <p className="mt-1 text-[12.5px] text-muted">Every kept post is read; you get a table of quotes. <AskingCosts /></p>
            </div>
            <div>
              <a
                href={`#/selection/${s.id}/comments`}
                className="inline-flex rounded-md border border-rule bg-card px-3.5 py-2 text-sm font-medium text-ink hover:bg-[#f3f0e9]"
              >
                Fetch comments
              </a>
              <p className="mt-1 text-[12.5px] text-muted">Comments under these posts, without names. Jev then judges them, which costs money.</p>
            </div>
            <div>
              <a
                href={`#/combine/${s.id}`}
                className="inline-flex rounded-md border border-rule bg-card px-3.5 py-2 text-sm font-medium text-ink hover:bg-[#f3f0e9]"
              >
                Combine with another selection
              </a>
              <p className="mt-1 text-[12.5px] text-muted">A new selection from what this and another kept. It costs nothing.</p>
            </div>
          </div>
        ) : null}
      </header>

      <MadeFor selectionId={s.id} ready={made} />
      {made ? <CommentSetsCard selectionId={s.id} /> : null}

      {!made ? (
        <Callout tone="accent" title="This selection is still being made">
          The numbers are those of the moment you opened this page. A post that waits for its turn counts as without an answer until it is judged.
        </Callout>
      ) : null}
      <Warnings warnings={selectionWarnings(s, s.collection.status)} selectionId={s.id} projectId={s.projectId} />
      <QuietGap selection={s} />
      {made && combined ? <NoticeBox notice={nearlySame(combined.operation, s.stages.kept, sideOriginals(combined))} /> : null}
      {jevWasOff(s.snapshot) ? (
        <Callout tone="warn" title="Jev was off">
          Every post that passed the prefilter was kept without being judged, so its scores of 1.00 say nothing.
        </Callout>
      ) : null}

      {combined && hasIncompleteSide(combined) ? (
        <Callout tone="warn" title="Posts may be missing">
          {COMBINED_OF_INCOMPLETE}: its filtering ended early or a request to Jev failed.
        </Callout>
      ) : null}
      {combined?.sides.some((x) => x.commentSets > 0) ? (
        <p className="text-[13px] text-muted">
          {combined.sides.filter((x) => x.commentSets > 0).map((x) => `“${x.shortName}”`).join(' and ')} {combined.sides.filter((x) => x.commentSets > 0).length === 1 ? 'has' : 'have'} comments
          fetched for it. They aren’t carried over; fetch comments for this selection to have them here.
        </p>
      ) : null}

      <StageCountsCard stages={s.stages} chosen={unjudged} />
      <PostList
        scope={{ selectionId: s.id }}
        title="Posts and verdicts"
        chosen={unjudged}
        subtitle={
          combined
            ? 'Every post of the collection, with what each of the two said of it under its short name.'
            : changes
              ? 'Every post of the collection: whether it is in the group of the comparison.'
            : found
            ? 'Every post of the collection: whether it was among the chosen findings.'
            : 'A filter can miss relevant posts: read what was dropped to see whether this one does. The two numbers after “jev” are relevance and signal (how much substance a post has), each from 0 to 1.'
        }
      />
      {s.digests.length > 0 ? (
        <Card>
          <CardHeader title={`Digests (${formatNumber(s.digests.length)})`} subtitle="Documents written from this selection." />
          <div className="px-5 py-3">
            {s.digests.map((d) => (
              <DigestRow key={d.id} digest={d} />
            ))}
          </div>
        </Card>
      ) : null}
      <Questions of="selections" id={s.id} />
      {combined ? <CombinedCard combination={combined} /> : changes ? <FromChangesCard from={changes} /> : found ? <FromFindingsCard from={found} /> : <SelectionFacts snapshot={s.snapshot} />}
      <Card>
        <CardHeader title="About this selection" />
        <div className="space-y-3 px-5 py-4">
          <p className="text-[13px] text-muted">
            {combined ? 'It was combined from two selections and holds posts of' : found || changes ? 'It holds posts of' : 'A selection is one filtering of a collection: the posts that met its criteria. It filters'}{' '}
            <a className="text-accent underline" href={`#/collection/${s.collection.id}`}>
              {s.collection.name ? (
                <>
                  the collection “<bdi>{s.collection.name}</bdi>”
                </>
              ) : s.collection.mergedOf ? (
                <>
                  the merged collection of <bdi>{s.collection.mergedOf.join(' + ')}</bdi>
                </>
              ) : (
                <>the collection of {collectionName(s.collection)}</>
              )}
            </a>
            .
            {combined ? null : found ? (
              // What was deleted is said at the top.
              s.madeFromDeleted ? null : (
                <>
                  {' '}
                  <a className="text-accent underline" href={`#/compare/${found.selectionId}/${s.id}`}>
                    Compare it with the selection the findings came from
                  </a>
                  .
                </>
              )
            ) : s.madeFromDeleted ? (
              <> It was made from a selection that was deleted.</>
            ) : madeFrom && s.startedElsewhere ? (
              <>
                {' '}
                It started with the settings of{' '}
                <a className="text-accent underline" href={`#/selection/${madeFrom}`}>
                  a selection of one of the parts
                </a>
                .
              </>
            ) : madeFrom ? (
              <>
                {' '}
                It was made from{' '}
                <a className="text-accent underline" href={`#/selection/${madeFrom}`}>
                  another selection
                </a>
                .{' '}
                <a className="text-accent underline" href={`#/compare/${madeFrom}/${s.id}`}>
                  Compare the two
                </a>
                .
              </>
            ) : null}
            {s.runId ? (
              <>
                {' '}
                <a className="text-accent underline" href={`#/run/${s.runId}`}>
                  See the run that made it
                </a>
                .
              </>
            ) : null}{' '}
            {combined ? 'No model was asked for it.' : found || changes ? NOTHING_ASKED : s.costUsd === null ? 'Its cost is unknown.' : `Jev cost ${formatUsd(s.costUsd)}.`}
          </p>
          {s.changed?.length ? <Changed fields={s.changed} /> : null}
          <DeleteButton kind="selection" id={s.id} onDeleted={() => navigate(`collection/${s.collection.id}`)} />
        </div>
      </Card>
    </div>
  );
}

/** On the subscription a question costs no dollars, only tokens, which its form names. */
function AskingCosts() {
  const [subscription, setSubscription] = useState(false);
  useEffect(() => {
    api.chatModels().then((c) => setSubscription(c.source === 'claude'), () => {});
  }, []);
  return <>{subscription ? 'It uses your Claude subscription.' : 'It costs money.'}</>;
}

/** A combined selection has no criteria to change: those of its sides are, where they are still there. */
function SideForms({ combination: c }: { combination: NonNullable<SelectionDetail['combination']> }) {
  const there = c.sides.filter((s) => s.exists);
  const withCriteria = there.filter((s) => s.madeBy.kind === 'criteria');
  const without = there.filter((s) => s.madeBy.kind !== 'criteria');
  const links = (sides: typeof there, joined: string, address: (id: string) => string) =>
    sides.map((s, i) => (
      <React.Fragment key={s.id}>
        {i > 0 ? joined : ''}
        <a className="text-accent underline break-words" href={address(s.id)}>
          “<bdi>{s.shortName}</bdi>”
        </a>
      </React.Fragment>
    ));
  return (
    <p className="text-[12.5px] text-muted">
      Combined from two selections, so it has no criteria to change.{' '}
      {there.length === 0 ? 'Both were deleted.' : null}
      {withCriteria.length > 0 ? (
        <>To change one side, make a new selection from {links(withCriteria, ' or ', (id) => `#/selection/${id}/new`)} and combine again. </>
      ) : null}
      {without.length > 0 ? (
        <>
          {links(without, ' and ', (id) => `#/selection/${id}`)}{' '}
          {without.length === 1 ? 'has no criteria either; its page says what it was made from.' : 'have no criteria either; their pages say what they were made from.'}
        </>
      ) : null}
    </p>
  );
}

/** What it asked otherwise than the selection it was made from, each with what it was. */
function Changed({ fields }: { fields: FieldComparison[] }) {
  return (
    <div>
      <p className="text-[13px] font-medium text-ink">Changed from the one it was made from</p>
      <dl className="mt-1 space-y-1">
        {fields.map((f) => {
          const { label, format } = fieldWords(f.key);
          return (
            <div key={f.key} className="text-[13px] break-words">
              <dt className="inline font-medium text-ink">{label}: </dt>
              <dd className="inline text-muted">
                <SnapshotValue value={f.second} format={format} /> (was <SnapshotValue value={f.first} format={format} />)
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
