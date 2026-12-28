// The form for a new selection: the values to change, beside what they would keep.

import React from 'react';
import { Button, Callout, Card, CardHeader, Field, Input } from '../ui';
import { RuleEffectsCard } from './RuleEffects';
import { Warnings } from '../warnings/Warnings';
import { shifted, warningsFor, type Warning } from '../../shared/warnings';
import { RuleFields } from './RuleFields';
import { Switch } from './Switch';
import { countWords } from '../../shared/words';
import { expectedCost } from './words';
import { CriteriaFields } from './CriteriaFields';
import { EstimateCard } from './EstimateCard';
import { ModelField } from './ModelField';
import { NearTheLine, PreviewCounts, PreviewLine } from './PreviewResult';
import { ThresholdField } from './ThresholdField';
import { WalkTopicBeside } from '../walkTopic/WalkTopicBeside';
import { ORIGIN_WORDS } from '../../shared/selectionThresholds';
import type { PublicConfig } from '../../shared/types';
import { SWITCHABLE_KINDS, thresholdWords, type SelectionSettings, type SettingKey, type SwitchableKind } from '../../shared/selectionSettings';
import { MAX_NAME_LENGTH } from '../../shared/names';
import type { Movable, SelectionPreview } from '../../shared/newSelection';

const SWITCH_WORDS: Record<SwitchableKind, { label: string; help: string }> = {
  promotion: { label: 'Drop promotions', help: 'Adverts, sponsoring, giveaways and recruiting.' },
  off_topic: { label: 'Drop off-topic posts', help: 'Posts Jev says are about something else.' },
};

function NewRunValues({ relevanceThreshold, minSignal, from }: PublicConfig['selection']) {
  const relevance = thresholdWords(relevanceThreshold);
  const signal = thresholdWords(minSignal);
  return from.relevanceThreshold === from.minSignal ? (
    <>
      A new run would use relevance {relevance} and signal {signal} ({ORIGIN_WORDS[from.minSignal]}).{' '}
    </>
  ) : (
    <>
      A new run would use relevance {relevance} ({ORIGIN_WORDS[from.relevanceThreshold]}) and signal {signal} ({ORIGIN_WORDS[from.minSignal]}).{' '}
    </>
  );
}

/** What the preview's numbers warn about. While Jev still has to be asked there is nothing to count. */
function previewWarnings(p: SelectionPreview, toAsk: number): Warning[] {
  return warningsFor({
    read: toAsk > 0 ? 0 : p.posts.total,
    kept: toAsk > 0 ? 0 : p.posts.kept,
    droppedByPrefilter: p.posts.droppedByPrefilter ?? 0,
    withoutAnswer: toAsk > 0 ? 0 : p.posts.withoutAnswer,
    brokeOff: false,
    collectionIncomplete: p.collectionStatus === 'incomplete',
    incompleteParts: p.incompleteParts,
    jevOff: p.jevOff,
    relevanceThreshold: p.settings.relevanceThreshold,
  });
}

export function NewSelectionForm({
  preview,
  settings,
  moved,
  name,
  fromName,
  fromParts = false,
  busy,
  stale = false,
  error = null,
  onChange,
  onName,
  onMake,
  onShowCost,
  onAskAgain,
  projectId,
  newRun,
  applied,
  onApply,
}: {
  preview: SelectionPreview;
  settings: SelectionSettings;
  /** The value that the preview's examples were chosen by. */
  moved: Movable;
  name: string;
  /** What the selection that is started from is called. */
  fromName: string;
  /** The first selection of a merged collection (#159): there is no old one, so nothing is compared with one. */
  fromParts?: boolean;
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
  /** For the warning whose step is to walk again. */
  projectId?: string;
  /** What a new run would use; the form starts with the values of the selection it is made from. */
  newRun?: PublicConfig['selection'];
  /**
   * The values are applied even unchanged: they were worked out by a scope check for a selection that doesn’t
   * know its own (#149), or the user asked for it with the button (#260).
   */
  applied?: 'check' | 'button';
  /** Given where the values shown can be applied unchanged. */
  onApply?: () => void;
}) {
  // What Jev would have to be asked first: until then there is nothing to count.
  const toAsk = preview.ask?.posts ?? 0;
  const note = (key: SettingKey) =>
    preview.origins[key] === 'reconstructed' ? 'reconstructed for the old selection' : preview.known[key] ? null : 'old value unknown';
  const unknown = Object.values(preview.known).some((known) => !known);
  const { known } = preview;
  // The topic and the model are applied only once Jev is asked, a rule only once it is changed: the button is for the others.
  const canApply = !known.relevanceThreshold || !known.minSignal || !known.dropKinds;

  return (
    <div className="space-y-5">
      {unknown && !preview.jevOff ? (
        <Callout tone="warn" title="Some old values aren’t known">
          {applied === 'check' ? (
            <>This selection comes from an older version that didn’t keep all of its values. The thresholds below were worked out from Jev’s stored scores.</>
          ) : applied === 'button' ? (
            <>
              Relevance, signal and the two switches below are applied and recorded.
              {known.criteria && known.model && known.prefilter ? null : ' The topic and the model are only once Jev is asked, a rule only once you change it.'}
            </>
          ) : (
            <>
              This selection comes from an older version that didn’t keep all of its values. The form starts with the config’s values and the
              project’s brief. Unchanged, the new selection is a copy. Once you change a threshold, a switch or a rule, those shown here are applied and
              recorded; the topic and the model are only once Jev is asked.
            </>
          )}
          {!applied && canApply && onApply ? (
            <div className="mt-2">
              <Button size="sm" onClick={onApply}>
                Apply these values
              </Button>
            </div>
          ) : null}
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
      >
        <ModelField value={settings.model} onChange={(model) => onChange({ ...settings, model }, moved)} />
      </CriteriaFields>

      {preview.jevOff && !preview.ask ? (
        <Callout tone="warn" title="Jev was switched off">
          Every post that passed the prefilter was kept without Jev being asked. There are no scores, so thresholds would change nothing. A new
          selection is a copy of this one, unless you change the criteria or the rules.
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
              {newRun ? <NewRunValues {...newRun} /> : null}
              Lower values keep more of the relevant posts, and more that aren’t. Measured: at the walk’s 0.55 and 0.35 the filter can miss up to
              half of the relevant posts when the topic is narrow. Look at the posts just below the line to find out.
            </p>
            <div className="space-y-3 border-t border-rule pt-4">
              {SWITCHABLE_KINDS.map((kind) => (
                <Switch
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

      <RuleFields
        rules={settings.prefilter}
        origins={preview.ruleOrigins}
        notes={preview.ruleNotes}
        start={preview.start.prefilter}
        error={error?.startsWith('Advert pattern') ? error : null}
        onChange={(prefilter) => onChange({ ...settings, prefilter }, moved)}
      />
      {/* Of a first selection (#159) there are no old rules that let anything in or drop it. */}
      {preview.rules && !fromParts ? <RuleEffectsCard effects={preview.rules} stale={stale} /> : null}

      {preview.ask ? <EstimateCard ask={preview.ask} stale={stale} /> : null}
      {toAsk > 0 && !preview.rules ? null : <PreviewCounts preview={preview} fromName={fromName} fromParts={fromParts} stale={stale} onAskAgain={onAskAgain} />}
      <Warnings
        warnings={previewWarnings(preview, toAsk)}
        projectId={projectId}
        onStep={(step) => {
          if (step === 'ask_again') return onAskAgain ?? null;
          if (step === 'looser' || step === 'stricter') return () => onChange(shifted(settings, step), 'relevanceThreshold');
          return null;
        }}
      />

      <Card>
        <div className="space-y-3 p-5">
          <Field label="Name (optional)" hint="Without one it is named after what you changed.">
            <Input value={name} onChange={(e) => onName(e.target.value)} maxLength={MAX_NAME_LENGTH} placeholder={preview.madeName} dir="auto" />
          </Field>
          {preview.differences.length > 0 && !fromParts ? (
            <p className="text-[13px] break-words text-muted">Differs from “<span dir="auto">{fromName}</span>”: {preview.differences.join(', ')}.</p>
          ) : null}
          {error ? <Callout tone="bad">{error}</Callout> : null}
          <Button variant="primary" loading={busy || (Boolean(onShowCost) && stale)} onClick={onShowCost ?? onMake}>
            {onShowCost ? 'Show the cost first' : toAsk > 0 ? 'Ask Jev and make this selection' : 'Make this selection'}
          </Button>
          <p className="text-[12.5px] text-muted">
            {onShowCost
              ? 'What Jev is asked, or about which posts, has changed. What that takes is worked out before anything starts.'
              : toAsk > 0
                ? `Jev is asked about ${countWords(toAsk, 'post')}: ${expectedCost(preview.ask!.costUsd)}.${fromParts ? '' : ' The old selection stays as it is.'}`
                : `It costs nothing: Jev’s stored answers are used again.${fromParts ? '' : ' The old selection stays as it is.'}`}
          </p>
        </div>
      </Card>

      {(preview.jevOff && !preview.ask) || toAsk > 0 ? null : <NearTheLine preview={preview} moved={moved} />}
      {toAsk > 0 ? null : <PreviewLine preview={preview} fromParts={fromParts} stale={stale} />}
    </div>
  );
}
