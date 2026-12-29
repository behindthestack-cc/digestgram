// The scope check's own values of a project (#148): one folded part, each value with a sentence
// behind an "i" and the app's value as its placeholder. An empty field keeps the app's.

import React, { useEffect, useState } from 'react';
import { askedInstead, useClaudeName } from '../claudeModels';
import { request } from '../api';
import { Button, Callout, Card, Field, Input, Select, Textarea } from '../ui';
import { CHECK_LIMIT_USD, DEFAULT_LIMITS, DEFAULT_SIZES } from '../../shared/scopeCheck';
import type { ProjectScopeSettings, ScopeAppSettings } from '../../shared/scopeSettings';

const NUMBERS = [
  ['fitsShare', 'Fits from', DEFAULT_LIMITS.fitsShare, 'The question fits when the selection holds at least this share of the posts that matter, from 0 to 1.'],
  ['mayMissShare', 'May miss from', DEFAULT_LIMITS.mayMissShare, 'From this share the selection may miss some posts; below it, it was made for something else.'],
  ['tooLittle', 'Too little under', DEFAULT_LIMITS.tooLittle, 'With fewer posts that matter in the whole collection, the collection has too little on the question.'],
  ['selected', 'Selected posts asked', DEFAULT_SIZES.selected, 'How many posts the selection kept are drawn at random and asked.'],
  ['leftOut', 'Left-out posts asked', DEFAULT_SIZES.leftOut, 'How many posts Jev left out are drawn at random and asked.'],
  ['limitUsd', 'Most one check costs (USD)', CHECK_LIMIT_USD, 'A check takes smaller samples and reads less when it would cost more.'],
] as const;

type NumberKey = (typeof NUMBERS)[number][0];
/** `digest`: whether a digest’s check starts by itself; '' as the app has it. */
export type Typed = Record<NumberKey | 'readerModel' | 'words', string> & { off: boolean; digest: '' | 'yes' | 'no' };

export function typedFrom(own: ProjectScopeSettings): Typed {
  const numbers = Object.fromEntries(NUMBERS.map(([key]) => [key, own[key] === undefined ? '' : String(own[key])])) as Record<NumberKey, string>;
  return { ...numbers, readerModel: own.readerModel ?? '', words: (own.words ?? []).join('\n'), off: own.automatic === false, digest: own.automaticDigest === undefined ? '' : own.automaticDigest ? 'yes' : 'no' };
}

export function settingsFrom(typed: Typed): ProjectScopeSettings {
  const numbers = Object.fromEntries(NUMBERS.filter(([key]) => typed[key].trim() !== '').map(([key]) => [key, Number(typed[key].replace(',', '.'))]));
  const words = typed.words.split('\n').map((w) => w.trim()).filter(Boolean);
  return {
    ...(typed.off ? { automatic: false } : {}),
    ...(typed.digest ? { automaticDigest: typed.digest === 'yes' } : {}),
    ...numbers,
    ...(typed.readerModel.trim() ? { readerModel: typed.readerModel.trim() } : {}),
    ...(words.length > 0 ? { words } : {}),
  };
}

/** The project’s two switches; `app`: the app’s, null while they aren’t known. */
export function ScopeSwitches({ typed, app, change }: { typed: Pick<Typed, 'off' | 'digest'>; app: Pick<ScopeAppSettings, 'automatic' | 'automaticDigest'> | null; change: (patch: Partial<Typed>) => void }) {
  if (app && !app.automatic) {
    return <p className="text-[13px] text-ink">No check starts by itself in any project: that is switched off under Settings. Each question and digest has a button for it.</p>;
  }
  const appHas = app ? `: ${app.automaticDigest ? 'it starts by itself' : 'it waits for its button'}` : '';
  return (
    <>
      <label className="flex items-start gap-2 text-[13px] text-ink">
        <input type="checkbox" className="mt-0.5" checked={!typed.off} onChange={(e) => change({ off: !e.target.checked })} />
        Start a check by itself for this project’s questions
      </label>
      {typed.off ? (
        <p className="text-[12.5px] text-muted">No digest’s check starts by itself then either. Each question and digest has a button for it.</p>
      ) : (
        <Field label="A digest’s check" info="It can often only give a wide range, so the app has it wait for its button unless you say otherwise.">
          <Select value={typed.digest} onChange={(e) => change({ digest: e.target.value as Typed['digest'] })}>
            <option value="">As in the app’s Settings{appHas}</option>
            <option value="yes">Starts by itself</option>
            <option value="no">Waits for its button</option>
          </Select>
        </Field>
      )}
    </>
  );
}

export function ProjectScopeCard({
  own,
  app,
  saving,
  onSave,
}: {
  own: ProjectScopeSettings;
  /** The app's values that aren't constants. */
  app: { readerModel: string };
  saving: boolean;
  /** Gives back why it couldn't be saved. */
  onSave: (settings: ProjectScopeSettings) => Promise<string | null>;
}) {
  const claudeAsked = useClaudeName()('second');
  const [typed, setTyped] = useState(() => typedFrom(own));
  // The page says it too, far above this last part of it.
  const [error, setError] = useState<string | null>(null);
  const [switches, setSwitches] = useState<ScopeAppSettings | null>(null);
  useEffect(() => {
    // Without them the card only doesn’t say how the app has it.
    request<ScopeAppSettings>('/api/scope-check/settings').then(setSwitches, () => {});
  }, []);
  const change = (patch: Partial<Typed>) => setTyped((t) => ({ ...t, ...patch }));
  const changed = JSON.stringify(settingsFrom(typed)) !== JSON.stringify(settingsFrom(typedFrom(own)));
  return (
    <Card className="lg:col-span-2">
      <details>
        <summary className="cursor-pointer px-5 py-4 text-[15px] font-semibold text-ink">Scope check</summary>
        <div className="space-y-4 border-t border-rule p-5">
          <p className="text-[13px] text-muted">Whether a selection holds the posts a question is about. An empty field keeps the app’s value.</p>
          <ScopeSwitches typed={typed} app={switches} change={change} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {NUMBERS.map(([key, label, app_, info]) => (
              <Field key={key} label={label} info={info}>
                <Input inputMode="decimal" placeholder={String(app_)} value={typed[key]} onChange={(e) => change({ [key]: e.target.value })} />
              </Field>
            ))}
            <Field label="Second model" info="The model that reads in full the posts Jev is unsure about." hint={claudeAsked ? askedInstead(claudeAsked) : undefined}>
              <Input disabled={claudeAsked !== null} placeholder={app.readerModel} value={typed.readerModel} onChange={(e) => change({ readerModel: e.target.value })} />
            </Field>
          </div>
          <Field label="Search words that always count (one a line)" info="Every check of this project also searches for these words, such as names and local expressions.">
            <Textarea dir="auto" rows={3} value={typed.words} onChange={(e) => change({ words: e.target.value })} />
          </Field>
          <Button size="sm" loading={saving} disabled={!changed} onClick={() => void onSave(settingsFrom(typed)).then(setError)}>
            Save
          </Button>
          {error ? <Callout tone="bad">{error}</Callout> : null}
        </div>
      </details>
    </Card>
  );
}
