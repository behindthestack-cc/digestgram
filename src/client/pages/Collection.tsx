// The page of a collection: what a walk read.

import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { Button, Callout, Card, CardHeader, Pill, formatDateTime, Spinner, Stat, formatNumber } from '../ui';
import { PART_STATE_WORDS, collectionName, madeCollectionName } from '../names';
import { Rename } from '../Rename';
import { RefreshBox } from '../refresh/CollectionLine';
import { DeleteButton } from '../deletion/DeleteButton';
import { navigate } from '../navigation/route';
import { CollectionFacts } from '../collections/CollectionFacts';
import { SeedLine } from '../seeds/SeedLine';
import { ChannelList } from '../collections/ChannelList';
import { SelectionRow } from '../collections/SelectionRow';
import { PostList } from '../posts/PostList';
import { CompareChooser } from '../compare/CompareChooser';
import type { CollectionDetail, PartState } from '../../shared/collections';
import type { WalkState } from '../../shared/walkCounts';
import { countWords } from '../../shared/words';
import { MadeFrom, MadeInto } from '../merge/MergedFacts';
import { incompletePartsWords } from '../../shared/warnings';

export function CollectionPage({ id }: { id: string }) {
  const [collection, setCollection] = useState<CollectionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setCollection(null);
    setError(null);
    api
      .collection(id)
      .then((r) => setCollection(r.collection))
      .catch((err) => setError(loadFailure(err)));
  }, [id]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!collection) return <Spinner />;
  const rename = async (name: string) => {
    await api.rename('collection', id, name);
    setCollection((await api.collection(id)).collection);
  };
  return <CollectionView key={collection.id} collection={collection} onRename={rename} />;
}

const WALK_OF: Record<PartState, WalkState> = { being_made: 'going', finished: 'done', incomplete: 'ended' };

const orUnknown = (n: number | null) => (n === null ? 'unknown' : formatNumber(n));

export function CollectionView({
  collection: c,
  onRename = async () => {},
}: {
  collection: CollectionDetail;
  onRename?: (name: string) => Promise<void>;
}) {
  const withoutAnswer = c.selections.find((s) => s.id === c.counts.selectionId)?.stages.withoutAnswer ?? 0;
  const merged = c.merged;
  const incompleteParts = merged?.parts.filter((p) => p.status === 'incomplete').map((p) => p.shortName) ?? [];
  return (
    <div className="space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${c.projectId}`}>
            {c.projectName || 'project'}
          </a>{' '}
          · collection
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-2.5 text-[22px] font-semibold tracking-tight text-ink">
          <Rename what="collection" name={collectionName(c)} given={c.name ?? ''} onSave={onRename} />
          <Pill tone={c.status === 'finished' ? 'ok' : 'warn'}>{PART_STATE_WORDS[c.status]}</Pill>
        </div>
        {merged ? (
          <p className="mt-0.5 text-[12.5px] text-muted">Merged {formatDateTime(c.createdAt)}</p>
        ) : c.name ? (
          <p className="mt-0.5 text-[12.5px] text-muted">Read {madeCollectionName(c)}</p>
        ) : null}
        <SeedLine seeds={c.seeds} />
      </header>

      <RefreshBox collectionId={c.id} beingMade={c.status === 'being_made'} />

      {c.status === 'incomplete' ? (
        <Callout tone="warn" title="This collection is incomplete">
          {merged ? incompletePartsWords(incompleteParts) : 'The walk ended before it was done (cancelled, failed or interrupted). It holds what was read until then.'}
        </Callout>
      ) : c.status === 'being_made' ? (
        <Callout tone="accent" title="The walk is still going">The numbers are those of the moment you opened this page; open it again for newer ones.</Callout>
      ) : null}

      {merged ? (
        <Card>
          <div className="grid grid-cols-2 gap-x-5 gap-y-3 px-5 py-4 lg:grid-cols-4">
            <Stat label="Posts" value={formatNumber(c.counts.read)} hint={`${countWords(c.channelCount, 'channel')}, each post once`} />
            <Stat label="Without text" value={formatNumber(c.counts.withoutText)} hint="Posts without text (only a picture, video or file). No text tool can see what is in them." />
            <Stat label="In several parts" value={formatNumber(merged.postsInSeveral)} hint="Posts that more than one part had." />
            <Stat label="Edited" value={formatNumber(merged.editedPosts)} hint="Posts whose text differs between parts. The list marks them." />
          </div>
        </Card>
      ) : null}
      {merged ? <MadeFrom merged={merged} projectId={c.projectId} /> : null}

      {merged ? null : (
      <Card>
        <div className="grid grid-cols-2 gap-x-5 gap-y-3 px-5 py-4 lg:grid-cols-4">
          <Stat label="Posts read" value={formatNumber(c.counts.read)} hint={`${countWords(c.channelCount, 'channel')} reached`} />
          <Stat label="Without text" value={formatNumber(c.counts.withoutText)} hint="Posts without text (only a picture, video or file). No text tool can see what is in them. They are among the prefilter's drops." />
          <Stat label="Dropped by prefilter" value={orUnknown(c.counts.droppedByPrefilter)} hint="By fixed rules: too short, adverts, repeats. In the walk's selection." />
          <Stat label="Judged by Jev" value={orUnknown(c.counts.judged)} hint={`Posts the classifier answered about, in the walk's selection.${withoutAnswer > 0 ? ` ${formatNumber(withoutAnswer)} more got no answer.` : ''}`} />
        </div>
        {c.counts.selectionId === null ? (
          <p className="border-t border-rule px-5 py-3 text-[12.5px] text-muted">
            {c.selections.length === 0
              ? 'There is no selection of this collection.'
              : 'The walk’s own selection was deleted, so what its prefilter and Jev did is unknown here.'}
          </p>
        ) : null}
      </Card>
      )}

      <Card>
        <CardHeader title="Selections" subtitle="Each selection filters these posts by its criteria and keeps its own verdicts." />
        {c.selections.length === 0 && merged ? (
          <div className="space-y-3 px-5 py-5 text-[13px] text-muted">
            <p>
              There is no selection of it yet. The first one starts from the settings of a part’s selection, and Jev’s stored answers for these
              posts are used again where the question is the same.
            </p>
            <Button variant="primary" onClick={() => navigate(`collection/${c.id}/new`)}>
              Make a selection
            </Button>
          </div>
        ) : c.selections.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-muted">
            There is no selection of this collection. A new one is always made from an existing one, so these posts can be read and searched
            here, but not filtered again. A new walk makes a new collection with a selection.
          </p>
        ) : (
          <div className="divide-y divide-rule">
            {c.selections.map((s) => (
              <SelectionRow key={s.id} selection={s} incompleteCollection={c.status === 'incomplete'} offerNew />
            ))}
            {/* Without a selection that has criteria to start from, a merged collection still offers its first (#160). */}
            {merged && c.selections.every((s) => s.combination || s.fromFindings || s.fromChanges) ? (
              <p className="px-5 py-3 text-[12.5px] text-muted">
                <a className="text-accent underline" href={`#/collection/${c.id}/new`}>
                  Make a selection by criteria
                </a>
                , starting from the settings of a part’s selection.
              </p>
            ) : null}
          </div>
        )}
        <CompareChooser selections={c.selections} />
      </Card>

      <PostList scope={{ collectionId: c.id }} title="All posts" subtitle="Every post that was read, without the verdicts of any selection." />
      <ChannelList channels={c.channels} merged={Boolean(merged)} walk={WALK_OF[c.status]} />
      {merged ? null : <CollectionFacts snapshot={c.snapshot} />}
      <Card>
        <CardHeader title="About this collection" />
        <div className="space-y-3 px-5 py-4">
          <p className="text-[13px] text-muted">
            {merged
              ? 'A merged collection holds the channels and posts of its parts. It never changes, and the parts stay as they are.'
              : 'A collection is the channels that were read and every post there, whether it was kept or not. It never changes.'}{' '}
            Selections are filterings of it.
            {c.runId ? (
              <>
                {' '}
                <a className="text-accent underline" href={`#/run/${c.runId}`}>
                  See the run that made it
                </a>
                .
              </>
            ) : null}
          </p>
          {c.mergedInto?.length ? <MadeInto made={c.mergedInto} /> : null}
          <DeleteButton kind="collection" id={c.id} onDeleted={() => navigate(`project/${c.projectId}`)} />
        </div>
      </Card>
    </div>
  );
}
