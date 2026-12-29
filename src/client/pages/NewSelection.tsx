// The page where a new selection is made from another one, with a preview that follows the values.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, loadFailure } from '../api';
import { useApp } from '../appState';
import { navigate } from '../navigation/route';
import { selectionName } from '../names';
import { NewSelectionForm } from '../selection/NewSelectionForm';
import { latestOnly } from '../selection/latestOnly';
import { Callout, Spinner } from '../ui';
import type { SelectionDetail } from '../../shared/collections';
import type { Movable, SelectionPreview } from '../../shared/newSelection';
import { shifted } from '../../shared/warnings';
import { refusedPatterns } from '../../shared/prefilterSettings';
import { sameQuestion, sameSetting, type Criteria, type SelectionSettings } from '../../shared/selectionSettings';
import { FromCheckView } from '../scopeCheck/FromCheck';
import { scopeApi } from '../scopeCheck/api';
import { criteriaWith } from '../scopeCheck/suggested';
import { askedDraft } from '../questions/draft';
import type { CriteriaSuggestion, SelectionPrefill } from '../../shared/wayOut';

/** How long after the last move the preview is asked for, in milliseconds. */
const PAUSE = 250;

export function NewSelectionPage({
  id,
  askAgain: startAskingAgain = false,
  step,
  check,
}: {
  id: string;
  askAgain?: boolean;
  /** A warning's button asked for the threshold to be moved already. */
  step?: 'looser' | 'stricter';
  /** A way out of this scope check fills the form in (#149). */
  check?: string;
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
  const [prefill, setPrefill] = useState<SelectionPrefill | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  /** What all suggestions cost together; null before one was asked for. */
  const [suggestedUsd, setSuggestedUsd] = useState<number | null>(null);
  const [suggestedTokens, setSuggestedTokens] = useState(0);
  /** The criteria that the check or its last suggestion filled in. */
  const filledCriteria = useRef<Criteria | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  /** The values are applied even unchanged: a scope check filled them in so (#149), or the button was clicked (#260). */
  const [applied, setApplied] = useState<'check' | 'button'>();
  const apply = applied !== undefined;

  const latest = useMemo(
    () =>
      latestOnly(
        async (question: Partial<SelectionSettings> & { moved: Movable; askAgain?: boolean; apply?: boolean }) => ({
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
    setApplied(undefined);
    api.selection(id).then(
      (r) => setFrom(r.selection),
      (err: Error) => setError(loadFailure(err)),
    );
    let over = false;
    const plain = () => latest.ask({ moved: 'relevanceThreshold', askAgain: startAskingAgain });
    if (!check) plain();
    else
      scopeApi.prefill(check).then(
        ({ prefill: filled }) => {
          if (over) return;
          if (filled.way === 'collection' || filled.selectionId !== id) return plain();
          setPrefill(filled);
          if (filled.apply) setApplied('check');
          setAdded(filled.added);
          setNote(filled.note);
          filledCriteria.current = filled.settings.criteria;
          latest.ask({ ...filled.settings, moved: 'relevanceThreshold', ...(filled.apply ? { apply: true } : {}) });
        },
        // The check is gone: the form opens as it always does.
        () => !over && plain(),
      );
    return () => {
      over = true;
      latest.stop();
    };
  }, [id, latest, startAskingAgain, check]);

  const change = (next: SelectionSettings, what: Movable) => {
    setSettings(next);
    // A broken pattern is named under its field; the preview keeps what it showed.
    if (preview && refusedPatterns(next.prefilter, preview.start.prefilter).length > 0) return;
    setStale(true);
    latest.ask({ ...next, moved: what, askAgain, ...(apply ? { apply } : {}) });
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
    latest.ask({ ...settings, moved, askAgain: again, ...(apply ? { apply } : {}) });
  };

  const applyShown = () => {
    if (!settings) return;
    setApplied('button');
    setStale(true);
    latest.ask({ ...settings, moved, askAgain, apply: true });
  };

  const make = async () => {
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      const madeFor = check && prefill ? { checkId: check, ...askedDraft(id, prefill.question) } : undefined;
      const made = await api.makeSelection(id, { ...settings, name, askAgain, shownPosts: preview?.ask?.posts ?? 0, ...(apply ? { apply } : {}), ...(madeFor ? { madeFor } : {}) });
      navigate(`run/${made.runId}`);
    } catch (err) {
      setCostsMore(err instanceof ApiError && err.status === 409);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // The answer comes seconds after the click, and the user may have changed the form meanwhile.
  const take = useRef<(suggestion: CriteriaSuggestion) => void>(() => {});
  take.current = (suggestion) => {
    setAdded(suggestion.added);
    setNote(suggestion.note);
    setSuggestedUsd((usd) => (usd ?? 0) + suggestion.costUsd);
    setSuggestedTokens((tokens) => tokens + Number(suggestion.subscriptionTokens || 0));
    if (!settings) return;
    const criteria = criteriaWith(settings.criteria, filledCriteria.current ?? settings.criteria, suggestion);
    filledCriteria.current = suggestion.criteria;
    change({ ...settings, criteria }, moved);
  };
  const suggest = () => {
    if (!check) return;
    setSuggesting(true);
    scopeApi
      .criteria(check)
      .then(
        ({ suggestion }) => take.current(suggestion),
        (err: Error) => setNote(err.message),
      )
      .finally(() => setSuggesting(false));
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
      {prefill ? <FromCheckView prefill={prefill} added={added} note={note} costUsd={suggestedUsd} tokens={suggestedTokens} busy={suggesting} onSuggest={suggest} /> : null}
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
        applied={applied}
        onApply={applyShown}
      />
    </div>
  );
}
