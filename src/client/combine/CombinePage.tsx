// Where two selections are combined into a new one: what comes of each choice is seen before anything is made (#160).

import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { navigate } from '../navigation/route';
import { selectionName, collectionName, PART_STATE_WORDS } from '../names';
import { Button, Callout, Card, CardHeader, Input, Select, Spinner, formatNumber } from '../ui';
import { SharedTime } from '../merge/words';
import { NoticeBox } from '../warnings/NoticeBox';
import { nearlySame, unevenSize } from '../../shared/combineWarnings';
import { SizesPicture } from './SizesPicture';
import { nameSeeds } from '../seeds/nameSeeds';
import { seedName } from '../../shared/seeds';
import { combineApi } from './api';
import { EMPTY_RESULT, EXAMPLE, OPERATIONS, operationSentence, type CombineOperation } from '../../shared/combine';
import type { CombinePreview } from '../../shared/combinePreview';
import type { CollectionSummary } from '../../shared/collections';
import { MAX_SHORT_NAME } from '../../shared/merge';
import { countWords } from '../../shared/words';

/** What the groups of the list are called: with their seed channels only where two would be called the same (#172). */
function groupLabels(collections: CollectionSummary[]): string[] {
  const names = collections.map(collectionName);
  return collections.map((c, i) => {
    const same = collections.filter((_, j) => names[j] === names[i]);
    const line = same.length > 1 ? nameSeeds(same.map((x) => x.seeds))[same.indexOf(c)] : undefined;
    // An option group's label is text, so each name is set apart by its characters alone.
    const channels = line ? ` · Seed channels: ${line.named.map((s) => `\u2068${seedName(s)}\u2069`).join(', ')}${line.more ? ` and ${line.more} more` : ''}` : '';
    return `Collection: ${names[i]}${channels}`;
  });
}

/** The same group with the two sides the other way round. */
const swapped = (o: CombineOperation): CombineOperation => (o === 'only_first' ? 'only_second' : o === 'only_second' ? 'only_first' : o);

const addressOf = (first: string, second?: string, group?: CombineOperation): string =>
  ['combine', first, second, group].filter(Boolean).join('/');

export function CombinePage({ first, second, group }: { first: string; second?: string; group?: CombineOperation }) {
  const [start, setStart] = useState<{ projectId: string; projectName: string; name: string; collections: CollectionSummary[] } | null>(null);
  const [preview, setPreview] = useState<{ of: string; preview: CombinePreview } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let over = false;
    setStart(null);
    setError(null);
    api
      .selection(first)
      .then(async ({ selection }) => {
        const { collections } = await api.projectCollections(selection.projectId);
        if (!over) setStart({ projectId: selection.projectId, projectName: selection.projectName, name: selectionName(selection), collections });
      })
      .catch((err) => !over && setError(loadFailure(err)));
    return () => {
      over = true;
    };
  }, [first]);

  const key = `${first}/${second ?? ''}`;
  useEffect(() => {
    if (!second) return;
    let over = false;
    setError(null);
    combineApi.preview(first, second).then(
      (r) => !over && setPreview({ of: `${first}/${second}`, preview: r.preview }),
      (err: Error) => !over && setError(err.message),
    );
    return () => {
      over = true;
    };
  }, [first, second]);

  if (!start) return error ? <Callout tone="bad">{error}</Callout> : <Spinner />;
  const others = start.collections
    .map((c) => ({ collection: c, selections: c.selections.filter((s) => s.id !== first && s.status !== 'being_made') }))
    .filter((c) => c.selections.length > 0);
  const labels = groupLabels(others.map((o) => o.collection));

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${start.projectId}`}>
            {start.projectName || 'project'}
          </a>{' '}
          ·{' '}
          <a className="hover:text-accent" href={`#/selection/${first}`}>
            selection
          </a>{' '}
          · combine
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-ink">Combine two selections</h1>
        <p className="mt-1 text-[13px] text-muted">
          Makes a new selection from what two selections kept. The two stay as they are, no model is asked and Telegram isn’t used.
        </p>
      </header>

      <Card>
        <CardHeader title="The two" />
        <div className="space-y-3 px-5 py-4 text-[13px]">
          <p>
            The first: <bdi className="font-medium break-words text-ink">{start.name}</bdi>
          </p>
          {others.length === 0 ? (
            <p className="text-muted">This project has no other finished selection to combine it with.</p>
          ) : (
            <label className="block">
              <span className="mb-1 block">The second</span>
              <Select value={second ?? ''} onChange={(e) => navigate(addressOf(first, e.target.value || undefined, group))}>
                <option value="">Choose a selection</option>
                {others.map(({ collection, selections }, i) => (
                  <optgroup key={collection.id} label={labels[i]}>
                    {selections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {selectionName(s)} (kept {formatNumber(s.stages.kept)}
                        {s.status === 'finished' ? '' : `, ${PART_STATE_WORDS[s.status]}`})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </label>
          )}
          {second ? (
            <Button size="sm" onClick={() => navigate(addressOf(second, first, group && swapped(group)))}>
              Swap the two
            </Button>
          ) : null}
        </div>
      </Card>

      {error ? <Callout tone="bad">{error}</Callout> : null}
      {!second || error ? null : preview?.of !== key ? (
        <Spinner />
      ) : (
        <CombineForm key={key} preview={preview.preview} group={group} projectId={start.projectId} />
      )}
    </div>
  );
}

export function CombineForm({ preview: p, group, projectId }: { preview: CombinePreview; group?: CombineOperation; projectId?: string }) {
  const [a, b] = p.sides;
  const choices: CombineOperation[] = group ? [group] : [...OPERATIONS];
  const [picked, setPicked] = useState<CombineOperation | null>(() => choices.find((o) => p.sizes[o] > 0) ?? null);
  const [names, setNames] = useState<[string, string]>([a.shortName, b.shortName]);
  const [collectionNames, setCollectionNames] = useState<[string, string]>(p.merge?.shortNames ?? ['', '']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown: [string, string] = [names[0] || a.shortName, names[1] || b.shortName];
  const commentSets = a.commentSets + b.commentSets;

  const make = async () => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const { runId } = await combineApi.start({
        first: a.id,
        second: b.id,
        operation: picked,
        names,
        ...(p.merge?.needed ? { collectionNames } : {}),
      });
      navigate(`run/${runId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <Card>
        <CardHeader title="A short name for each" subtitle="It is shown beside every post, so that you see which of the two kept it." />
        <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
          {p.sides.map((side, i) => (
            <label key={side.id} className="block min-w-0 text-[13px]">
              <span className="mb-1 block break-words text-muted">
                {i === 0 ? 'First' : 'Second'}: <bdi>{side.name}</bdi>
              </span>
              <Input
                dir="auto"
                maxLength={MAX_SHORT_NAME * 2}
                value={names[i]}
                onChange={(e) => setNames(i === 0 ? [e.target.value, names[1]] : [names[0], e.target.value])}
              />
            </label>
          ))}
        </div>
      </Card>

      {p.merge ? (
        <Card>
          <CardHeader title="They are of different collections" />
          <div className="space-y-3 px-5 py-4 text-[13px]">
            {p.merge.needed ? (
              <>
                <p>
                  The two collections are merged into a new one first, each post once, and the combined selection belongs to that.
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {p.sides.map((side, i) => (
                    <label key={side.id} className="block min-w-0">
                      <span className="mb-1 block break-words text-muted">
                        Short name of the collection <bdi>{side.collection.name}</bdi>
                      </span>
                      <Input
                        dir="auto"
                        value={collectionNames[i]}
                        onChange={(e) => setCollectionNames(i === 0 ? [e.target.value, collectionNames[1]] : [collectionNames[0], e.target.value])}
                      />
                    </label>
                  ))}
                </div>
              </>
            ) : p.merge.held ? (
              <p>One of the two collections already holds the other as a part, so that one is used and nothing is merged.</p>
            ) : (
              <p>A merged collection of exactly these two exists already. It is used and nothing is merged again.</p>
            )}
            {p.merge.held ? null : <SharedTime sharedTime={p.merge.sharedTime} uneven={p.merge.uneven} projectId={projectId} />}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={group ? 'The posts of this group' : 'Which posts the new one holds'} />
        <div className="divide-y divide-rule">
          {choices.map((o) => (
            <label key={o} className={`flex items-start gap-3 px-5 py-3 ${p.sizes[o] > 0 ? 'cursor-pointer' : ''}`}>
              <input
                type="radio"
                name="operation"
                className="mt-1 h-4 w-4 shrink-0 accent-(--color-accent)"
                checked={picked === o}
                disabled={p.sizes[o] === 0}
                onChange={() => setPicked(o)}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium break-words text-ink">{operationSentence(o, shown)}</span>
                <span className="block text-[12px] leading-snug text-muted">{EXAMPLE[o]}</span>
                {p.sizes[o] === 0 ? <span className="block text-[12px] text-warn">{EMPTY_RESULT}</span> : null}
              </span>
              <span className="text-right">
                <span className="block text-[17px] font-semibold text-ink tabular-nums">{formatNumber(p.sizes[o])}</span>
                <span className="block text-[11.5px] text-muted">{p.sizes[o] === 1 ? 'post' : 'posts'}</span>
              </span>
            </label>
          ))}
        </div>
        {group ? (
          <p className="border-t border-rule px-5 py-3 text-[12.5px]">
            <a className="text-accent underline" href={`#/${addressOf(a.id, b.id)}`}>
              Choose from the three ways of combining instead
            </a>
          </p>
        ) : (
          <SizesPicture overlap={p.overlap} names={shown} operation={picked} />
        )}
      </Card>

      {/* The other ways give posts of one side, or posts that both have: no side is larger there. */}
      {picked === 'either' ? <NoticeBox notice={unevenSize(p.sides.map((side, i) => ({ name: shown[i]!, posts: side.kept })))} /> : null}
      {picked ? (
        <NoticeBox
          notice={nearlySame(picked, p.sizes[picked], [
            { id: a.id, name: shown[0], kept: a.kept, exists: true },
            { id: b.id, name: shown[1], kept: b.kept, exists: true },
          ])}
        />
      ) : null}
      <Notes preview={p} names={shown} />
      {commentSets > 0 ? (
        <p className="text-[13px] text-muted">
          {countWords(commentSets, 'comment set')} of these two stay with them. The new selection starts without comments; you can fetch them for it.
        </p>
      ) : null}

      {error ? <Callout tone="bad">{error}</Callout> : null}
      <Button variant="primary" loading={busy} disabled={!picked} onClick={() => void make()}>
        {picked ? `Make a selection of ${countWords(p.sizes[picked], 'post')}` : 'Nothing to make'}
      </Button>
    </>
  );
}

/** What is worth knowing about the two before their posts are put together. */
function Notes({ preview: p, names }: { preview: CombinePreview; names: [string, string] }) {
  const lines: string[] = [];
  p.sides.forEach((_, i) => {
    const other = names[1 - i]!;
    if (p.unanswered[i]!) {
      const also = p.unansweredInOther[i]!;
      lines.push(
        `“${names[i]}” has no answer for ${countWords(p.unanswered[i]!, 'post')}, which ${p.unanswered[i] === 1 ? 'doesn’t' : 'don’t'} count as kept there.${also ? ` “${other}” kept ${formatNumber(also)} of them.` : ''}`,
      );
    }
    if (p.neverInOther[i]!) {
      lines.push(`${countWords(p.neverInOther[i]!, 'post')} that “${other}” kept ${p.neverInOther[i] === 1 ? 'was' : 'were'} never in the collection of “${names[i]}”, so nobody judged ${p.neverInOther[i] === 1 ? 'it' : 'them'} there.`);
    }
  });
  if (p.edited) lines.push(`${countWords(p.edited, 'post')} ${p.edited === 1 ? 'has' : 'have'} another text in one collection than in the other. The later reading is kept, and both verdicts stay.`);
  const incomplete = p.sides.flatMap((s, i) => (s.incomplete ? [`“${names[i]}”`] : []));
  return (
    <>
      {incomplete.length > 0 ? (
        <Callout tone="warn" title={`${incomplete.join(' and ')} ${incomplete.length === 1 ? 'is' : 'are'} incomplete`}>
          The filtering ended early or a request to Jev failed, so posts may be missing from the new selection. You can combine anyway.
        </Callout>
      ) : null}
      {lines.length > 0 ? (
        <ul className="space-y-1 text-[13px] text-muted">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
