// The page where a new selection is made from another one, with a preview that follows the values.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, loadFailure } from '../api';
import { navigate, useApp } from '../App';
import { selectionName } from '../names';
import { NewSelectionForm } from '../selection/NewSelectionForm';
import { latestOnly } from '../selection/latestOnly';
import { Callout, Spinner } from '../ui';
import type { SelectionDetail } from '../../shared/collections';
import type { Movable, SelectionPreview } from '../../shared/newSelection';
import { shifted } from '../../shared/warnings';
import { refusedPatterns } from '../../shared/prefilterSettings';
import { sameQuestion, sameSetting, type SelectionSettings } from '../../shared/selectionSettings';

/** How long after the last move the preview is asked for, in milliseconds. */
const PAUSE = 250;

export function NewSelectionPage({
  id,
  askAgain: startAskingAgain = false,
  step,
}: {
  id: string;
  askAgain?: boolean;
  /** A warning's button asked for the threshold to be moved already. */
  step?: 'looser' | 'stricter';
}) {
  const [from, setFrom] = useState<SelectionDetail | null>(null);
  const { status } = useApp();
  const [preview, setPreview] = useState<SelectionPreview | null>(null);
  const [settings, setSettings] = useState<SelectionSettings | null>(null);
  /** The value that the shown examples were chosen by. */
  const [moved, setMoved] = useState<Movable>('relevanceThreshold');
  const [stale, setStale] = useState(false);
  const [askAgain, setAskAgain] = useState(startAskingAgain);
  /** Whether the shown preview is one of asking again. */
  const [previewedAgain, setPreviewedAgain] = useState(startAskingAgain);
  /** The start was refused because more would be asked than the preview says. */
  const [costsMore, setCostsMore] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latest = useMemo(
    () =>
      latestOnly(
        async (question: Partial<SelectionSettings> & { moved: Movable; askAgain?: boolean }) => ({
          answer: (await api.previewSelection(id, question)).preview,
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
        PAUSE,
      ),
    [id],
  );

  useEffect(() => {
    setFrom(null);
    setPreview(null);
    setSettings(null);
    setName('');
    api.selection(id).then(
      (r) => setFrom(r.selection),
      (err: Error) => setError(loadFailure(err)),
    );
    latest.ask({ moved: 'relevanceThreshold', askAgain: startAskingAgain });
    return () => latest.stop();
  }, [id, latest, startAskingAgain]);

  const change = (next: SelectionSettings, what: Movable) => {
    setSettings(next);
    // A broken pattern is named under its field; the preview keeps what it showed.
    if (preview && refusedPatterns(next.prefilter, preview.start.prefilter).length > 0) return;
    setStale(true);
    latest.ask({ ...next, moved: what, askAgain });
  };

  const stepped = useRef(false);
  useEffect(() => {
    if (!step || stepped.current || !settings) return;
    stepped.current = true;
    change(shifted(settings, step), 'relevanceThreshold');
  });

  const previewNow = (again: boolean) => {
    if (!settings) return;
    setAskAgain(again);
    setStale(true);
    latest.ask({ ...settings, moved, askAgain: again });
  };

  const make = async () => {
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      const made = await api.makeSelection(id, { ...settings, name, askAgain, shownPosts: preview?.ask?.posts ?? 0 });
      navigate(`run/${made.runId}`);
    } catch (err) {
      setCostsMore(err instanceof ApiError && err.status === 409);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!from || !preview || !settings) return error ? <Callout tone="bad">{error}</Callout> : <Spinner />;

  // Until the preview is that of the question and the rules in the form, the cost it shows is another one's.
  const costSeen =
    !costsMore &&
    previewedAgain === askAgain &&
    sameQuestion(preview.settings, settings) &&
    sameSetting('prefilter', preview.settings, settings);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/selection/${id}`}>
            back to the selection
          </a>
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-ink">New selection</h1>
        <p className="mt-1 text-[13px] break-words text-muted">
          A copy of “<span dir="auto">{selectionName(from)}</span>” in {from.projectName || 'this project'} that you can change.
        </p>
      </header>
      <NewSelectionForm
        preview={preview}
        settings={settings}
        moved={moved}
        name={name}
        fromName={selectionName(from)}
        busy={busy}
        stale={stale}
        error={error}
        onChange={change}
        onName={setName}
        onMake={() => void make()}
        onShowCost={costSeen ? undefined : () => previewNow(askAgain)}
        onAskAgain={askAgain ? undefined : () => previewNow(true)}
        projectId={from.projectId}
        newRun={status?.config.selection}
      />
    </div>
  );
}
