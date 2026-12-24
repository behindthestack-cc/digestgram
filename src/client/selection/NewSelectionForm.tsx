// The form for a new selection: the values to change, beside what they would keep.

import React from 'react';
import { Button, Callout, Card, CardHeader, Field, Input, cx } from '../ui';
import { NearTheLine, PreviewCounts, PreviewLine } from './PreviewResult';
import { ThresholdField } from './ThresholdField';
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
  onChange,
  onName,
  onMake,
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
  onChange: (settings: SelectionSettings, moved: Movable) => void;
  onName: (name: string) => void;
  onMake: () => void;
}) {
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
          This selection comes from an older version that didn’t keep all of its values. The form starts with the config’s values. Unchanged, the
          new selection is a copy. Once you change something, the values shown here are applied and recorded.
        </Callout>
      ) : null}

      {preview.jevOff ? (
        <Callout tone="warn" title="Jev was switched off">
          Every post that passed the prefilter was kept without Jev being asked. There are no scores, so thresholds would change nothing, and a new
          selection is a copy of this one.
        </Callout>
      ) : (
        <Card>
          <CardHeader title="What a post needs to be kept" subtitle="Jev scored every post from 0 to 1. Changing these costs nothing." />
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

      <PreviewCounts preview={preview} fromName={fromName} stale={stale} />

      <Card>
        <div className="space-y-3 p-5">
          <Field label="Name (optional)" hint="Without one it is named after what you changed.">
            <Input value={name} onChange={(e) => onName(e.target.value)} maxLength={120} placeholder={preview.madeName} dir="auto" />
          </Field>
          <Button variant="primary" loading={busy} onClick={onMake}>
            Make this selection
          </Button>
          <p className="text-[12.5px] text-muted">It costs nothing: Jev’s stored answers are used again. The old selection stays as it is.</p>
        </div>
      </Card>

      {preview.jevOff ? null : <NearTheLine preview={preview} moved={moved} />}
      <PreviewLine preview={preview} />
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
