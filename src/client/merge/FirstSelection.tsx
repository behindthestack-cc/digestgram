// The form of the first selection of a merged collection. It has no selection to be a copy of, so it
// starts with the settings of a selection of one of its parts (#159).

import React, { useEffect, useMemo, useState } from 'react';
import { ApiError, api, loadFailure } from '../api';
import { navigate, useApp } from '../App';
import { collectionName } from '../names';
import { NewSelectionForm } from '../selection/NewSelectionForm';
import { latestOnly } from '../selection/latestOnly';
import { Callout, Card, CardHeader, Field, Select, Spinner, formatDateTime } from '../ui';
import type { CollectionDetail } from '../../shared/collections';
import type { Template } from '../../shared/merge';
import type { Movable, SelectionPreview } from '../../shared/newSelection';
import { refusedPatterns } from '../../shared/prefilterSettings';
import { sameQuestion, sameSetting, type SelectionSettings } from '../../shared/selectionSettings';
import { mergeApi } from './api';

export function FirstSelectionPage({ collectionId }: { collectionId: string }) {
  const { status } = useApp();
  const [collection, setCollection] = useState<CollectionDetail | null>(null);
  /** The selection whose settings were chosen; the server's choice while undefined. */
  const [from, setFrom] = useState<string | undefined>(undefined);
  const [preview, setPreview] = useState<SelectionPreview | null>(null);
  const [settings, setSettings] = useState<SelectionSettings | null>(null);
  const [moved, setMoved] = useState<Movable>('relevanceThreshold');
  const [stale, setStale] = useState(false);
  const [askAgain, setAskAgain] = useState(false);
  const [previewedAgain, setPreviewedAgain] = useState(false);
  const [costsMore, setCostsMore] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latest = useMemo(
    () =>
      latestOnly(
        async (question: Partial<SelectionSettings> & { from?: string; moved: Movable; askAgain?: boolean }) => ({
          answer: (await mergeApi.previewFirst(collectionId, question)).preview,
          moved: question.moved,
          askAgain: Boolean(question.askAgain),
        }),
        ({ answer, moved: asked, askAgain: again }) => {
          setPreview(answer);
          setMoved(asked);
          setPreviewedAgain(again);
          setCostsMore(false);
          setSettings((current) => current ?? answer.settings);
          setStale(false);
          setError(null);
        },
        (err) => {
          setStale(false);
          setError(loadFailure(err));
        },
        250,
      ),
    [collectionId],
  );

  useEffect(() => {
    api.collection(collectionId).then(
      (r) => setCollection(r.collection),
      (err: Error) => setError(loadFailure(err)),
    );
  }, [collectionId]);

  // Another part's settings replace the form's.
  useEffect(() => {
    setSettings(null);
    setAskAgain(false);
    latest.ask({ from, moved: 'relevanceThreshold' });
    return () => latest.stop();
  }, [latest, from]);

  const change = (next: SelectionSettings, what: Movable) => {
    setSettings(next);
    if (preview && refusedPatterns(next.prefilter, preview.start.prefilter).length > 0) return;
    setStale(true);
    latest.ask({ ...next, from, moved: what, askAgain });
  };

  const previewNow = (again: boolean) => {
    if (!settings) return;
    setAskAgain(again);
    setStale(true);
    latest.ask({ ...settings, from, moved, askAgain: again });
  };

  const make = async () => {
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      const made = await mergeApi.makeFirst(collectionId, { ...settings, from, name, askAgain, shownPosts: preview?.ask?.posts ?? 0 });
      navigate(`run/${made.runId}`);
    } catch (err) {
      setCostsMore(err instanceof ApiError && err.status === 409);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!collection || !preview || !settings || !preview.template) return error ? <Callout tone="bad">{error}</Callout> : <Spinner />;

  const costSeen =
    !costsMore &&
    previewedAgain === askAgain &&
    sameQuestion(preview.settings, settings) &&
    sameSetting('prefilter', preview.settings, settings);
  const { template } = preview;
  const source = template.from ? `the settings of “${template.part}”` : 'the project’s criteria';

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/collection/${collectionId}`}>
            back to the collection
          </a>
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-ink">New selection</h1>
        <p className="mt-1 text-[13px] break-words text-muted">
          The first selection of “<span dir="auto">{collectionName(collection)}</span>”.
        </p>
      </header>
      <TemplateCard template={template} onChoose={setFrom} />
      <NewSelectionForm
        preview={preview}
        settings={settings}
        moved={moved}
        name={name}
        fromName={source}
        fromParts
        busy={busy}
        stale={stale}
        error={error}
        onChange={change}
        onName={setName}
        onMake={() => void make()}
        onShowCost={costSeen ? undefined : () => previewNow(askAgain)}
        onAskAgain={askAgain ? undefined : () => previewNow(true)}
        projectId={collection.projectId}
        newRun={status?.config.selection}
      />
    </div>
  );
}

export function TemplateCard({ template, onChoose }: { template: Template; onChoose: (from: string) => void }) {
  return (
    <Card>
      <CardHeader title="Where these settings come from" />
      <div className="space-y-2 p-5 text-[13px] text-muted">
        {template.from === null ? (
          <p>None of the parts’ selections is left to start from, so these are the project’s present criteria.</p>
        ) : (
          <>
            <p>
              A selection of the part “<bdi>{template.part}</bdi>”. Jev’s stored answers of all parts are used again where the question is the
              same, so only posts that no part judged are asked about.
            </p>
            {template.choices.length > 1 ? (
              <Field label="Start from the settings of">
                <Select value={template.from} onChange={(e) => onChoose(e.target.value)}>
                  {template.choices.map((c) => (
                    <option key={c.selectionId} value={c.selectionId}>
                      {c.part}: {c.name || formatDateTime(c.createdAt)}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}
