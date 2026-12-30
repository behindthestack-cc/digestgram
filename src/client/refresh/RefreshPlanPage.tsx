// Before a refresh: what it repeats and what that costs, with "the same again" as the default and
// everything that can be changed folded below (#161).

import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { loadFailure } from '../api';
import { Button, Callout, Card, CardHeader, Spinner, formatDateTime } from '../ui';
import { navigate } from '../navigation/route';
import { refreshApi } from './api';
import { bySource, costWords, lineWords, totalTime } from './words';
import { formatNumber } from '../../shared/format';
import { countWords } from '../../shared/words';
import { NoticeBox } from '../warnings/NoticeBox';
import { incompleteOld } from '../../shared/combineWarnings';
import type { RefreshChoice, RefreshModels, RefreshPreview, RefreshSources } from '../../shared/refresh';
import type { ModelSource } from '../../shared/types';

/** So many settings are listed at once; more are folded. */
const FEW = 6;

const DEFAULT: RefreshChoice = { channels: 'again', window: 'same' };

export function RefreshPlanPage({ id }: { id: string }) {
  const [choice, setChoice] = useState<RefreshChoice>(DEFAULT);
  const [preview, setPreview] = useState<RefreshPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let over = false;
    setError(null);
    refreshApi.preview(id, choice).then(
      (p) => !over && setPreview(p),
      (err) => !over && setError(loadFailure(err)),
    );
    return () => {
      over = true;
    };
  }, [id, choice]);

  if (!preview) return error ? <Callout tone="bad">{error}</Callout> : <Spinner />;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { refreshId } = await refreshApi.start(id, choice, preview.source);
      navigate(`refresh/${refreshId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return <RefreshPlan id={id} preview={preview} choice={choice} onChoice={setChoice} busy={busy} error={error} onStart={() => void start()} />;
}

/** Which seed channels it walks from, where the project has others today (#172). */
function startsFrom({ began, today, notToday }: NonNullable<RefreshPreview['otherSeeds']>): string {
  const start = `It starts from the ${countWords(began, 'seed channel')} this collection began with`;
  return began === today
    ? `${start}. ${formatNumber(notToday)} of them ${notToday === 1 ? 'isn’t' : 'aren’t'} among the project’s of today.`
    : `${start}, not from the project’s ${formatNumber(today)} of today.`;
}

export function RefreshPlan({ id, preview, choice, onChoice, busy, error, onStart }: {
  id: string;
  preview: RefreshPreview;
  choice: RefreshChoice;
  onChoice: (choice: RefreshChoice) => void;
  busy: boolean;
  error: string | null;
  onStart: () => void;
}) {
  // The page shows the choice that the numbers belong to.
  const stale = preview.choice.channels !== choice.channels || preview.choice.window !== choice.window || preview.choice.models !== choice.models || JSON.stringify([preview.choice.ticked, preview.choice.comments]) !== JSON.stringify([choice.ticked, choice.comments]);

  const all = preview.selections.flatMap((s) => (s.why ? [] : [...(s.byWalk ? [] : [s.id]), ...s.analyses.filter((a) => !a.why).map((a) => a.id)]));
  const ticked = new Set(choice.ticked ?? all);
  const tick = (ids: string[], on: boolean) => {
    const next = new Set(ticked);
    ids.forEach((x) => (on ? next.add(x) : next.delete(x)));
    onChoice({ ...choice, ticked: [...next] });
  };
  const comments = new Set(choice.comments ?? []);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <button type="button" onClick={() => navigate(`collection/${id}`)} className="mb-1 flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted hover:text-accent">
          <ArrowLeft className="h-3.5 w-3.5" /> back to the collection
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">Refresh</h1>
        <p className="mt-1 text-[13px] text-muted">
          The same again with the settings of then, in a new collection. It holds the posts from {formatDateTime(new Date(preview.window.fromMs).toISOString())} to now, of each
          channel at most the newest {formatNumber(preview.window.perChannel)}. The old collection stays as it is; you can merge the two afterwards.
        </p>
        {choice.channels === 'again' && preview.otherSeeds ? <p className="mt-2 text-[13px] text-ink">{startsFrom(preview.otherSeeds)}</p> : null}
      </header>

      <Card>
        <CardHeader title="What it does, and what it costs" />
        <div className="divide-y divide-rule">
          {preview.lines.map((line, i) => (
            <div key={i} className="px-5 py-3">
              <p className="text-[13.5px] break-words text-ink" dir="auto">
                {line.label}
              </p>
              <p className="text-[12.5px] text-muted">{lineWords(line)}</p>
            </div>
          ))}
        </div>
        <div className="border-t border-rule px-5 py-3">
          <p className="text-[13.5px] font-semibold text-ink">In all {costWords(preview.total)}</p>
          <p className="text-[12.5px] text-muted">
            {totalTime(preview.total)} {preview.basis}
          </p>
          {preview.lines.some((l) => !['walk', 'merge'].includes(l.kind)) ? (
            <p className="mt-1 text-[12.5px] text-muted">
              The walk pays as it reads. Every step after it asks you first if it would cost more {preview.total.mostTokens ? 'dollars ' : ''}than shown, or if its price isn’t known
              {preview.total.mostTokens ? ', but not if it takes more tokens' : ''}.
            </p>
          ) : null}
        </div>
      </Card>

      {preview.incompleteOf ? <NoticeBox notice={incompleteOld('incomplete', preview.incompleteOf)} /> : null}
      {preview.missing.length > 0 ? (
        <Callout tone="warn" title="Not all of it can be repeated">
          {preview.missing.map((sentence, i) => (
            <p key={i} className="break-words">
              {sentence}
            </p>
          ))}
        </Callout>
      ) : null}
      {preview.assumed.length > 0 ? (
        <Callout tone="warn" title="Some settings of then aren’t known">
          {bySource(preview.assumed).map(({ from, values }) => (
            <details key={from} open={values.length <= FEW} className="mt-1">
              <summary className="cursor-pointer">
                {countWords(values.length, 'setting is', 'settings are')} taken from {from}
              </summary>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {values.map((v, i) => (
                  <li key={i} className="break-words">
                    <bdi>{v.what}</bdi>: <bdi>{v.used}</bdi>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </Callout>
      ) : null}
      {preview.sources ? <ModelChoice source={preview.source} sources={preview.sources} value={choice.models ?? 'current'} onChange={(models) => onChoice({ ...choice, models })} /> : null}
      {/* The original models that can't be asked aren't started at all, as their choice says. */}
      {preview.held && choice.models !== 'original' ? (
        <Callout tone="warn">
          {preview.held}. The refresh walks and asks Jev all the same, and stops before the first question or digest until you choose “Go on”.
        </Callout>
      ) : null}
      {preview.blocked ? <Callout tone="warn">{preview.blocked}</Callout> : null}
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <Button variant="primary" loading={busy || (stale && !error)} onClick={onStart}>
        Start the refresh
      </Button>

      <Card>
        <details>
          <summary className="cursor-pointer px-5 py-4 text-[15px] font-semibold text-ink">Change what is done</summary>
          <div className="space-y-5 border-t border-rule px-5 py-4 text-[13px]">
            <Radios
              name="channels"
              title="Which channels"
              value={choice.channels}
              onChange={(channels) => onChoice({ ...choice, channels })}
              options={[
                ['again', 'Walk again', 'From the same seed channels with the same depth and limits. It may find other channels.'],
                ['same', 'The same channels', 'Exactly those the old walk read. No new ones are looked for.'],
              ]}
            />
            <Radios
              name="window"
              title="Which time"
              value={choice.window}
              onChange={(window) => onChoice({ ...choice, window })}
              options={[
                ['same', 'The same length, up to now', 'It may overlap with the old collection.'],
                ['since', 'Since the old one was read', 'Only what came after its reading began.'],
              ]}
            />
            {preview.selections.length > 0 ? (
              <div>
                <p className="font-semibold text-ink">What is applied again</p>
                {preview.selections.map((s) => (
                  <div key={s.id} className="mt-2 space-y-1">
                    <Tick
                      label={s.label}
                      checked={!s.why && (s.byWalk || ticked.has(s.id))}
                      fixed={s.byWalk || s.why !== null}
                      note={s.why ?? (s.byWalk ? 'The walk makes it.' : null)}
                      onChange={(on) => tick([s.id, ...(on ? [] : s.analyses.map((a) => a.id))], on)}
                    />
                    <div className="space-y-1 pl-6">
                      {s.why
                        ? null
                        : s.analyses.map((a) => {
                            const selectionOn = s.byWalk || ticked.has(s.id);
                            const needs = a.needsComments && !comments.has(s.id) ? 'It read comments: tick “Fetch the comments again” too.' : null;
                            return (
                              <Tick
                                key={a.id}
                                label={`${a.kind === 'digest' ? 'Digest' : 'Question'}: ${a.label}`}
                                checked={!a.why && !needs && selectionOn && ticked.has(a.id)}
                                fixed={a.why !== null || needs !== null || !selectionOn}
                                note={a.why ?? needs ?? (selectionOn ? null : 'Its selection isn’t ticked.')}
                                onChange={(on) => tick([a.id], on)}
                              />
                            );
                          })}
                      {s.comments && !s.why ? (
                        <Tick
                          label="Fetch the comments again"
                          checked={comments.has(s.id)}
                          note={`A new set, with the last settings: ${s.comments.words}.`}
                          onChange={(on) => onChoice({ ...choice, comments: on ? [...comments, s.id] : [...comments].filter((x) => x !== s.id) })}
                        />
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </details>
      </Card>
    </div>
  );
}

/** One choice for the whole refresh, where the results are of another model source than today's (#182). */
function ModelChoice({ source, sources: { current, original }, value, onChange }: { source: ModelSource; sources: RefreshSources; value: RefreshModels; onChange: (value: RefreshModels) => void }) {
  const from = source === 'claude' ? 'on your Claude subscription' : 'from OpenRouter';
  const amount = (total: RefreshSources['current']['total']) => `In all ${costWords(total)}.`;
  const other = current.otherReader ? ' Another reader model reads every post of a question again, so some differences come from the model.' : '';
  const why = original.why === null ? '' : ` Can’t be chosen now: ${original.why.replace(/\.?$/, '.')}`;
  return (
    <Card className="px-5 py-4 text-[13px]">
      <Radios
        name="models"
        title="Which models"
        value={value}
        onChange={onChange}
        unavailable={original.why === null ? undefined : 'original'}
        options={[
          ['current', `Today’s models, ${from}`, `${amount(current.total)}${other}`],
          ['original', 'The original models', `${amount(original.total)} ${original.models.join(', ')}.${why}`],
        ]}
      />
    </Card>
  );
}

function Radios<T extends string>({ name, title, value, options, onChange, unavailable }: {
  name: string;
  title: string;
  value: T;
  options: [T, string, string][];
  onChange: (value: T) => void;
  /** An option that is shown and can't be chosen. */
  unavailable?: T;
}) {
  return (
    <fieldset>
      <legend className="font-semibold text-ink">{title}</legend>
      {options.map(([key, label, note]) => (
        <label key={key} className={`mt-1.5 flex items-start gap-2.5 ${key === unavailable ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
          <input type="radio" name={name} className="mt-1 h-4 w-4 shrink-0 accent-(--color-accent)" checked={value === key} disabled={key === unavailable} onChange={() => onChange(key)} />
          <span className="min-w-0">
            <span className={key === unavailable ? 'text-muted' : 'text-ink'}>{label}</span>
            <span className="block text-[12.5px] text-muted">{note}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Tick({ label, checked, fixed, note, onChange }: { label: string; checked: boolean; fixed?: boolean; note: string | null; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-(--color-accent)" checked={checked} disabled={fixed} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="break-words text-ink" dir="auto">
          {label}
        </span>
        {note ? <span className="block text-[12.5px] text-muted">{note}</span> : null}
      </span>
    </label>
  );
}
