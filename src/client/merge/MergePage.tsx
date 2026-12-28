// Where collections of a project are chosen to be merged: what they share is seen before anything starts (#159).

import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { api, loadFailure } from '../api';
import { navigate } from '../navigation/route';
import { PART_STATE_WORDS, collectionName } from '../names';
import { mergeable, shownCollections } from '../collections/ProjectCollections';
import { Button, Callout, Card, CardHeader, Input, Pill, Spinner, formatNumber } from '../ui';
import { mergedName, type MergePreview, type Overlap } from '../../shared/merge';
import { countWords } from '../../shared/words';
import type { CollectionSummary } from '../../shared/collections';
import { mergeApi } from './api';
import { SharedTime, coversWords } from './words';
import { SeedLine } from '../seeds/SeedLine';
import { nameSeeds } from '../seeds/nameSeeds';
import { NoticeBox } from '../warnings/NoticeBox';
import { unevenSize } from '../../shared/combineWarnings';

export function MergePage({ projectId }: { projectId: string }) {
  const [collections, setCollections] = useState<CollectionSummary[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [preview, setPreview] = useState<MergePreview | null>(null);
  /** The short names that were typed; the others are those the server suggests. */
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.projectCollections(projectId).then(
      (r) => setCollections(mergeable(shownCollections(r))),
      (err) => setError(loadFailure(err)),
    );
  }, [projectId]);

  useEffect(() => {
    setPreview(null);
    setError(null);
    if (chosen.length < 2) return;
    let over = false;
    mergeApi.preview(projectId, chosen).then(
      (r) => !over && setPreview(r.preview),
      (err: Error) => !over && setError(err.message),
    );
    return () => {
      over = true;
    };
  }, [projectId, chosen]);

  if (!collections) return error ? <Callout tone="bad">{error}</Callout> : <Spinner />;

  const seedLines = nameSeeds(collections.map((c) => c.seeds));
  const start = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const { runId } = await mergeApi.start(
        projectId,
        preview.parts.map((p) => ({ id: p.id, name: names[p.id] ?? p.shortName })),
      );
      navigate(`run/${runId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <button type="button" onClick={() => navigate(`project/${projectId}`)} className="mb-1 flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted hover:text-accent">
          <ArrowLeft className="h-3.5 w-3.5" /> back to the project
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">Merge collections</h1>
        <p className="mt-1 text-[13px] text-muted">
          Puts two or more collections of this project into a new one. Each post is in it once and remembers which parts it was in; the
          originals stay as they are. No model is asked and Telegram isn’t used.
        </p>
      </header>

      <Card>
        <CardHeader
          title="Choose collections"
          subtitle="Only collections of this project are listed: a project is one investigation, so collections of different projects can’t be merged."
        />
        {collections.length < 2 ? (
          <p className="px-5 py-6 text-[13px] text-muted">It takes two collections with posts, and this project has {collections.length === 0 ? 'none' : 'only one'}.</p>
        ) : (
          <div className="divide-y divide-rule">
            {collections.map((c, i) => (
              <label key={c.id} className="flex cursor-pointer items-start gap-3 px-5 py-3">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 shrink-0 accent-(--color-accent)"
                  checked={chosen.includes(c.id)}
                  onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((id) => id !== c.id))}
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
                    <span className="min-w-0 break-words" dir="auto">
                      {collectionName(c)}
                    </span>
                    {c.status !== 'finished' ? <Pill tone="warn">{PART_STATE_WORDS[c.status]}</Pill> : null}
                  </span>
                  <span className="block text-[12.5px] text-muted">
                    {countWords(c.posts, 'post')} · {countWords(c.channelCount, 'channel')}
                  </span>
                  <SeedLine naming={seedLines[i]} />
                </span>
              </label>
            ))}
          </div>
        )}
      </Card>

      {chosen.length < 2 ? (
        collections.length >= 2 ? <p className="text-[13px] text-muted">Choose two or more to see what they share.</p> : null
      ) : !preview ? (
        error ? null : <Spinner />
      ) : (
        <Seen
          preview={preview}
          collections={collections}
          projectId={projectId}
          names={names}
          onName={(id, name) => setNames({ ...names, [id]: name })}
        />
      )}

      {error ? <Callout tone="bad">{error}</Callout> : null}
      {preview && chosen.length >= 2 ? (
        <Button variant="primary" loading={busy} onClick={() => void start()}>
          Merge {countWords(preview.parts.length, 'collection')}
        </Button>
      ) : null}
    </div>
  );
}

function OverlapWords({ what, overlap: o, parts }: { what: string; overlap: Overlap; parts: number }) {
  return (
    <p className="text-[13.5px] text-ink">
      <span className="text-[19px] font-semibold tabular-nums">{formatNumber(o.total)}</span> {what} in the new collection
      <span className="block text-[12.5px] text-muted">
        {o.inSeveral === 0
          ? 'None is in more than one part.'
          : `${formatNumber(o.inSeveral)} ${o.inSeveral === 1 ? 'is' : 'are'} in more than one part${parts > 2 ? `, ${formatNumber(o.inAll)} in all of them` : ''}; each counts once.`}
      </span>
    </p>
  );
}

export function Seen({
  preview: p,
  collections,
  projectId,
  names,
  onName,
}: {
  projectId?: string;
  preview: MergePreview;
  collections: CollectionSummary[];
  names: Record<string, string>;
  onName: (id: string, name: string) => void;
}) {
  const nameOf = (id: string) => {
    const c = collections.find((x) => x.id === id);
    return c ? collectionName(c) : 'collection';
  };
  const incomplete = p.parts.filter((x) => x.status === 'incomplete');
  return (
    <>
      {p.sameParts.map((same) => (
        <Callout key={same.id} tone="accent">
          A merged collection of exactly these exists already:{' '}
          <a className="text-accent underline" href={`#/collection/${same.id}`}>
            <bdi>{mergedName(same.names)}</bdi>
          </a>
          . You can merge them again anyway.
        </Callout>
      ))}

      <Card>
        <CardHeader title="What they share" />
        <div className="space-y-3 p-5">
          <OverlapWords what="posts" overlap={p.posts} parts={p.parts.length} />
          <OverlapWords what="channels" overlap={p.channels} parts={p.parts.length} />
          <SharedTime sharedTime={p.sharedTime} uneven={p.uneven} projectId={projectId} />
          <NoticeBox notice={unevenSize(p.parts.map((x) => ({ name: names[x.id] || x.shortName, posts: x.posts })))} />
        </div>
      </Card>

      <Card>
        <CardHeader title="The parts" subtitle="Each gets a short name, which its posts are marked with." />
        <div className="divide-y divide-rule">
          {p.parts.map((part) => (
            <div key={part.id} className="space-y-1.5 px-5 py-3">
              <p className="text-[13.5px] break-words text-ink" dir="auto">
                {nameOf(part.id)}
              </p>
              <p className="text-[12.5px] text-muted">
                {countWords(part.posts, 'post')} · {countWords(part.channels, 'channel')} · {coversWords(part.from, part.to)}
              </p>
              <label className="block text-[12.5px] text-muted">
                Short name
                <Input value={names[part.id] ?? part.shortName} onChange={(e) => onName(part.id, e.target.value)} dir="auto" />
              </label>
            </div>
          ))}
        </div>
      </Card>

      {incomplete.length > 0 ? (
        <Callout tone="warn">
          {incomplete.length === 1 ? 'One part is' : `${formatNumber(incomplete.length)} parts are`} incomplete, so the merged collection will be marked
          incomplete too.
        </Callout>
      ) : null}
      {p.commentSets > 0 ? (
        <p className="text-[12.5px] text-muted">
          These have {countWords(p.commentSets, 'comment set')}. Comments stay with their collections: none goes into the new one, and new ones
          can be fetched for a selection of it.
        </p>
      ) : null}
    </>
  );
}
