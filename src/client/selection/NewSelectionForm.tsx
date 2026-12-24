// The form for a new selection: the values to change, beside what they would keep.

import React from 'react';
import { Button, Callout, Card, CardHeader, Field, Input, cx } from '../ui';
import { countWords, expectedCost } from './words';
import { CriteriaFields } from './CriteriaFields';
import { EstimateCard } from './EstimateCard';
import { ModelField } from './ModelField';
import { NearTheLine, PreviewCounts, PreviewLine } from './PreviewResult';
import { ThresholdField } from './ThresholdField';
import { WalkTopicBeside } from '../walkTopic/WalkTopicBeside';
import { SWITCHABLE_KINDS, type SelectionSettings, type SettingKey, type SwitchableKind } from '../../shared/selectionSettings';
import type { Movable, SelectionPreview } from '../../shared/newSelection';

const SWITCH_WORDS: Record<SwitchableKind, { label: string; help: string }> = {
  promotion: { label: 'Drop promotions', help: 'Adverts, sponsoring, giveaways and recruiting.' },
  off_topic: { label: 'Drop off-topic posts', help: 'Posts Jev says are about something else.' },
};

export function NewSelectionForm({
  preview,
  settings,
  moved,
  name,
  fromName,
  busy,
  stale = false,
  error = null,
  onChange,
  onName,
  onMake,
  onShowCost,
  onAskAgain,
}: {
  preview: SelectionPreview;
  settings: SelectionSettings;
  /** The value that the preview's examples were chosen by. */
  moved: Movable;
  name: string;
  /** What the selection that is started from is called. */
  fromName: string;
  busy: boolean;
  /** The preview is older than the settings. */
  stale?: boolean;
  /** Why the last preview or start failed. */
  error?: string | null;
  onChange: (settings: SelectionSettings, moved: Movable) => void;
  onName: (name: string) => void;
  onMake: () => void;
  /** Given while the preview is that of another question: nobody starts to pay without having seen the cost. */
  onShowCost?: () => void;
  /** Ask Jev again about the posts without an answer. */
  onAskAgain?: () => void;
}) {
  // What Jev would have to be asked first: until then there is nothing to count.
  const toAsk = preview.ask?.posts ?? 0;
  const note = (key: SettingKey) =>
    preview.origins[key] === 'reconstructed' ? 'reconstructed for the old selection' : preview.known[key] ? null : 'old value unknown';
  const unknown = Object.values(preview.known).some((known) => !known);

  return (
    <div className="space-y-5">
      {preview.collectionStatus === 'incomplete' ? (
        <Callout tone="warn" title="The collection is incomplete">
          The walk ended early, so there may be posts it never read. The new selection is marked as made from an incomplete collection.
        </Callout>
      ) : null}
      {unknown && !preview.jevOff ? (
        <Callout tone="warn" title="The old values aren’t known">
          This selection comes from an older version that didn’t keep all of its values. The form starts with the config’s values and the
          project’s brief. Unchanged, the new selection is a copy. Once you change a threshold or a switch, those shown here are applied and
          recorded; the topic and the model are only once Jev is asked.
        </Callout>
      ) : null}

      {preview.walkTopic ? <WalkTopicBeside topic={preview.walkTopic} /> : null}
      <CriteriaFields
        criteria={settings.criteria}
        note={
          preview.origins.criteria === 'reconstructed'
            ? 'These were reconstructed for the old selection. Nobody recorded what Jev was really asked, so its old answers aren’t used for a new question.'
            : preview.known.criteria
              ? null
              : 'Nobody recorded what Jev was asked for this selection, so these are the project’s, and its old answers aren’t used for a new question.'
        }
        onChange={(criteria) => onChange({ ...settings, criteria }, moved)}
      />
      <ModelField value={settings.model} onChange={(model) => onChange({ ...settings, model }, moved)} />

      {preview.jevOff && !preview.ask ? (
        <Callout tone="warn" title="Jev was switched off">
          Every post that passed the prefilter was kept without Jev being asked. There are no scores, so thresholds would change nothing, and a new
          selection is a copy of this one.
        </Callout>
      ) : (
        <Card>
          <CardHeader title="What a post needs to be kept" subtitle="Jev scores every post from 0 to 1. Changing these costs nothing." />
          <div className="space-y-5 p-5">
            <ThresholdField
              label="Relevance"
              help="How sure Jev is that the post belongs to the topic. Higher keeps fewer."
              note={note('relevanceThreshold')}
              value={settings.relevanceThreshold}
              onChange={(v) => onChange({ ...settings, relevanceThreshold: v }, 'relevanceThreshold')}
            />
            <ThresholdField
              label="Signal"
              help="How much substance the post has, from filler to a key development. Higher keeps fewer."
              note={note('minSignal')}
              value={settings.minSignal}
              onChange={(v) => onChange({ ...settings, minSignal: v }, 'minSignal')}
            />
            <p className="text-[12.5px] leading-snug text-muted">
              Measured: at the usual values (0.55 and 0.35) the filter can miss up to half of the relevant posts when the topic is narrow. Look at
              the posts just below the line to find out.
            </p>
            <div className="space-y-3 border-t border-rule pt-4">
              {SWITCHABLE_KINDS.map((kind) => (
                <KindSwitch
                  key={kind}
                  {...SWITCH_WORDS[kind]}
                  note={note('dropKinds')}
                  on={settings.dropKinds.includes(kind)}
                  onChange={(on) =>
                    onChange(
                      { ...settings, dropKinds: SWITCHABLE_KINDS.filter((k) => (k === kind ? on : settings.dropKinds.includes(k))) },
                      kind,
                    )
                  }
                />
              ))}
              {preview.kindsAsked ? null : (
                <p className="text-[12.5px] leading-snug text-warn">
                  Jev wasn’t asked what kind of post these are, so these two switches change nothing.
                </p>
              )}
            </div>
          </div>
        </Card>
      )}

      {preview.ask ? <EstimateCard ask={preview.ask} stale={stale} /> : null}
      {toAsk > 0 ? null : <PreviewCounts preview={preview} fromName={fromName} stale={stale} onAskAgain={onAskAgain} />}

      <Card>
        <div className="space-y-3 p-5">
          <Field label="Name (optional)" hint="Without one it is named after what you changed.">
            <Input value={name} onChange={(e) => onName(e.target.value)} maxLength={120} placeholder={preview.madeName} dir="auto" />
          </Field>
          {preview.differences.length > 0 ? (
            <p className="text-[13px] break-words text-muted">Differs from “<span dir="auto">{fromName}</span>”: {preview.differences.join(', ')}.</p>
          ) : null}
          {error ? <Callout tone="bad">{error}</Callout> : null}
          <Button variant="primary" loading={busy || (Boolean(onShowCost) && stale)} onClick={onShowCost ?? onMake}>
            {onShowCost ? 'Show the cost first' : toAsk > 0 ? 'Ask Jev and make this selection' : 'Make this selection'}
          </Button>
          <p className="text-[12.5px] text-muted">
            {onShowCost
              ? 'You changed what Jev is asked. What that takes is worked out before anything starts.'
              : toAsk > 0
                ? `Jev is asked about ${countWords(toAsk, 'post')}: ${expectedCost(preview.ask!.costUsd)}. The old selection stays as it is.`
                : 'It costs nothing: Jev’s stored answers are used again. The old selection stays as it is.'}
          </p>
        </div>
      </Card>

      {(preview.jevOff && !preview.ask) || toAsk > 0 ? null : <NearTheLine preview={preview} moved={moved} />}
      {toAsk > 0 ? null : <PreviewLine preview={preview} />}
    </div>
  );
}

function KindSwitch({
  label,
  help,
  note,
  on,
  onChange,
}: {
  label: string;
  help: string;
  note: string | null;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full cursor-pointer items-start gap-3 text-left">
      <span aria-hidden className={cx('mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5', on ? 'justify-end bg-accent' : 'bg-[#cfcabd]')}>
        <span className="h-4 w-4 rounded-full bg-white" />
      </span>
      <span className="min-w-0">
        <span className="text-[13.5px] font-medium text-ink">{label}</span>
        {note ? <span className="ml-2 text-[12px] text-warn">{note}</span> : null}
        <span className="block text-[12.5px] leading-snug text-muted">{help}</span>
      </span>
    </button>
  );
}
