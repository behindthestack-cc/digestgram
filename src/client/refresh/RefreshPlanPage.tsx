// Before a refresh: what it repeats and what that costs, with "the same again" as the default and
// everything that can be changed folded below (#161).

import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { loadFailure } from '../api';
import { Button, Callout, Card, CardHeader, Spinner, formatDateTime, formatDuration } from '../ui';
import { navigate } from '../App';
import { refreshApi } from './api';
import { money } from './words';
import type { RefreshChoice, RefreshPreview } from '../../shared/refresh';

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
  // The page shows the choice that the numbers belong to.
  const stale = preview.choice.channels !== choice.channels || preview.choice.window !== choice.window || JSON.stringify([preview.choice.ticked, preview.choice.comments]) !== JSON.stringify([choice.ticked, choice.comments]);

  const all = preview.selections.flatMap((s) => (s.why ? [] : [...(s.byWalk ? [] : [s.id]), ...s.analyses.filter((a) => !a.why).map((a) => a.id)]));
  const ticked = new Set(choice.ticked ?? all);
  const tick = (ids: string[], on: boolean) => {
    const next = new Set(ticked);
    ids.forEach((x) => (on ? next.add(x) : next.delete(x)));
    setChoice({ ...choice, ticked: [...next] });
  };
  const comments = new Set(choice.comments ?? []);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { refreshId } = await refreshApi.start(id, choice);
      navigate(`refresh/${refreshId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <button type="button" onClick={() => navigate(`collection/${id}`)} className="mb-1 flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted hover:text-accent">
          <ArrowLeft className="h-3.5 w-3.5" /> back to the collection
        </button>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">Refresh</h1>
        <p className="mt-1 text-[13px] text-muted">
          The same again with today’s posts, with the settings recorded then. The new collection holds only the posts from{' '}
          {formatDateTime(new Date(preview.window.fromMs).toISOString())} to {formatDateTime(new Date(preview.window.untilMs).toISOString())}. The old one stays; you can
          merge the two afterwards.
        </p>
      </header>

      <Card>
        <CardHeader title="What it does, and what it costs" subtitle="Posts that haven’t changed aren’t paid for again, so it usually costs less than the most." />
        <div className="divide-y divide-rule">
          {preview.lines.map((line, i) => (
            <div key={i} className="px-5 py-3">
              <p className="text-[13.5px] break-words text-ink" dir="auto">
                {line.label}
              </p>
              <p className="text-[12.5px] text-muted">
                at most {money(line.cost.most)}
                {line.cost.expected !== null && line.cost.expected !== line.cost.most ? ` · expected ${money(line.cost.expected)}` : ''}
                {line.seconds === null ? ' · time unknown' : ` · about ${formatDuration(line.seconds * 1000)}`}
                {line.telegram ? ` · Telegram: ${line.telegram}` : ''}
              </p>
            </div>
          ))}
        </div>
        <div className="border-t border-rule px-5 py-3">
          <p className="text-[13.5px] font-semibold text-ink">
            In all at most {money(preview.total.most)}
            {preview.total.expected !== null && preview.total.expected !== preview.total.most ? `, expected ${money(preview.total.expected)}` : ''}
          </p>
          <p className="text-[12.5px] text-muted">
            {preview.basis} If a step turns out dearer than shown, or its price isn’t known, it waits and asks you first.
          </p>
        </div>
      </Card>

      {preview.assumed.length > 0 ? (
        <Callout tone="warn" title="Some settings weren’t recorded then">
          <ul className="space-y-1">
            {preview.assumed.map((a, i) => (
              <li key={i} className="break-words">
                <bdi>{a.what}</bdi>: <bdi>{a.used}</bdi> ({a.from})
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}
      {preview.blocked ? <Callout tone="warn">{preview.blocked}</Callout> : null}
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <Button variant="primary" loading={busy || stale} onClick={() => void start()}>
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
              onChange={(channels) => setChoice({ ...choice, channels })}
              options={[
                ['again', 'Walk again', 'From the same seed channels with the same depth and limits. It may find other channels.'],
                ['same', 'The same channels', 'Exactly those the old walk read. No new ones are looked for.'],
              ]}
            />
            <Radios
              name="window"
              title="Which time"
              value={choice.window}
              onChange={(window) => setChoice({ ...choice, window })}
              options={[
                ['same', 'The same length, up to now', 'It may overlap with the old collection.'],
                ['since', 'Since the old one ended', 'Only what is new.'],
              ]}
            />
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
                        onChange={(on) => setChoice({ ...choice, comments: on ? [...comments, s.id] : [...comments].filter((x) => x !== s.id) })}
                      />
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </details>
      </Card>
    </div>
  );
}

function Radios<T extends string>({ name, title, value, options, onChange }: { name: string; title: string; value: T; options: [T, string, string][]; onChange: (value: T) => void }) {
  return (
    <fieldset>
      <legend className="font-semibold text-ink">{title}</legend>
      {options.map(([key, label, note]) => (
        <label key={key} className="mt-1.5 flex cursor-pointer items-start gap-2.5">
          <input type="radio" name={name} className="mt-1 h-4 w-4 shrink-0 accent-(--color-accent)" checked={value === key} onChange={() => onChange(key)} />
          <span className="min-w-0">
            <span className="text-ink">{label}</span>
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
