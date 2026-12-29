import { AppScopeCard } from '../settings/AppScope';
import React, { useCallback, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../appState';
import { useClaudeName, useOnClaude } from '../claudeModels';
import { Button, Callout, Card, CardHeader, Field, SectionTitle, Select, Spinner, formatNumber } from '../ui';
import { Thresholds } from '../settings/Thresholds';
import { ChatModelsCard } from '../settings/ChatModels';
import { GLOBAL_EFFORT_OPTIONS, GLOBAL_INFO, writerEffortHint } from '../settingsCopy';
import { DIGEST_LENGTHS } from '../../shared/digestLength';
import type { EffortChoice, GlobalSettings } from '../../shared/types';

type Field_ = 'reasoningEffort' | 'plannerReasoningEffort' | 'readerReasoningEffort' | 'reconcilerReasoningEffort';

export function SettingsPage() {
  const { status, refresh } = useApp();
  const claudeAsked = useClaudeName();
  const onClaude = useOnClaude();
  const [settings, setSettings] = useState<GlobalSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Field_ | 'reset' | null>(null);

  useEffect(() => {
    api
      .settings()
      .then(setSettings)
      .catch((err) => setError((err as Error).message));
  }, []);

  const save = useCallback(
    async (patch: Partial<Record<Field_, EffortChoice | null>>, field: Field_ | 'reset') => {
      setBusy(field);
      setError(null);
      try {
        setSettings(await api.saveSettings(patch));
        // The status carries the effective defaults to the project page and the wizard.
        await refresh();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(null);
      }
    },
    [refresh],
  );

  if (error && !settings) return <Callout tone="bad">{error}</Callout>;
  if (!settings) return <Spinner />;

  const fromApp = Object.values(settings.source).includes('app');

  const hint = (field: Field_) =>
    settings.source[field] === 'app'
      ? `Set here — config/config.yaml says “${settings.yaml[field]}”.`
      : 'From config/config.yaml.';

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">Settings</h1>
        <p className="mt-1 text-[13.5px] text-muted">
          Global defaults for every project. Changes are stored in the app’s database and override{' '}
          <code className="font-mono text-[12.5px]">config/config.yaml</code> without rewriting the file, so your comments
          and hand-tuned values stay untouched.
        </p>
      </header>

      {error ? <Callout tone="bad">{error}</Callout> : null}

      <ChatModelsCard />

      <Card>
        <CardHeader
          title="Reasoning effort"
          subtitle="How hard the reasoning models think before they answer. More thinking is slower and costs more tokens."
          action={
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              disabled={!fromApp || busy !== null}
              loading={busy === 'reset'}
              onClick={() => void save({ reasoningEffort: null, plannerReasoningEffort: null, readerReasoningEffort: null, reconcilerReasoningEffort: null }, 'reset')}
            >
              Back to config.yaml
            </Button>
          }
        />
        <div className="grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Default effort" info={GLOBAL_INFO.reasoningEffort} hint={<>{hint('reasoningEffort')} {writerEffortHint(claudeAsked('writer'))}</>}>
            <Select
              value={settings.reasoningEffort}
              disabled={busy !== null}
              onChange={(e) => void save({ reasoningEffort: e.target.value as EffortChoice }, 'reasoningEffort')}
            >
              {GLOBAL_EFFORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} — {o.note}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Planner effort" info={GLOBAL_INFO.plannerReasoningEffort} hint={hint('plannerReasoningEffort')}>
            <Select
              value={settings.plannerReasoningEffort}
              disabled={busy !== null}
              onChange={(e) => void save({ plannerReasoningEffort: e.target.value as EffortChoice }, 'plannerReasoningEffort')}
            >
              {GLOBAL_EFFORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} — {o.note}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reader effort" info={GLOBAL_INFO.readerReasoningEffort} hint={hint('readerReasoningEffort')}>
            <Select
              value={settings.readerReasoningEffort}
              disabled={busy !== null}
              onChange={(e) => void save({ readerReasoningEffort: e.target.value as EffortChoice }, 'readerReasoningEffort')}
            >
              {GLOBAL_EFFORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} — {o.note}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reconciler effort" info={GLOBAL_INFO.reconcilerReasoningEffort} hint={hint('reconcilerReasoningEffort')}>
            <Select
              value={settings.reconcilerReasoningEffort}
              disabled={busy !== null}
              onChange={(e) => void save({ reconcilerReasoningEffort: e.target.value as EffortChoice }, 'reconcilerReasoningEffort')}
            >
              {GLOBAL_EFFORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} — {o.note}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="border-t border-rule px-5 py-3 text-[12.5px] leading-relaxed text-muted">
          A project can still pick its own effort under <strong>Walk settings → Model effort</strong>; it overrides the
          default effort of the writer and the proofreader. The readers and the reconciler of your questions have the
          effort set here.
        </p>
      </Card>

      <AppScopeCard />

      {status ? (
        <Card>
          <CardHeader title="Tuning" subtitle={`Read-only — these live in config/config.yaml${onClaude ? ', except the Claude models, which are chosen above' : ''}.`} />
          <div className="grid gap-5 p-5 sm:grid-cols-3">
            <div>
              <SectionTitle>Crawl</SectionTitle>
              <dl className="space-y-1.5 text-[13px]">
                <Row k="default depth" v={status.config.crawl.maxDepth} />
                <Row k="similar per channel" v={status.config.crawl.maxSimilarPerChannel} />
                <Row k="max channels" v={status.config.crawl.maxChannelsTotal} />
                <Row k="posts per channel" v={status.config.crawl.postsPerChannel} />
                <Row k="lookback" v={`${status.config.crawl.lookbackHours}h`} />
              </dl>
            </div>
            <div>
              <SectionTitle>Gate</SectionTitle>
              <dl className="space-y-1.5 text-[13px]">
                <Row k="min kept posts" v={status.config.crawl.expandMinKeptPosts} />
                <Row k="min channel score" v={status.config.crawl.expandMinChannelScore} />
                <Row k="near-dup ≥" v={status.config.prefilter.nearDuplicateThreshold} />
              </dl>
            </div>
            <div>
              <SectionTitle>Models</SectionTitle>
              <dl className="space-y-1.5 text-[13px]">
                {(
                  [
                    ['planner', 'planner', status.config.llm.plannerModel],
                    ['proofreading', 'proofreader', status.config.llm.proofreadModel || status.config.llm.filterModel],
                    ['writer', 'writer', status.config.llm.writerModel],
                    ['reader', 'reader', status.config.llm.readerModel || status.config.llm.filterModel],
                    ['reconciler', 'reconciler', status.config.llm.reconcilerModel || status.config.llm.writerModel],
                  ] as const
                ).map(([label, role, named]) => (
                  <Row key={role} k={label} v={claudeAsked(role) ?? named} mono={!claudeAsked(role)} />
                ))}
                <Row k="writer max tokens" v={status.config.llm.writerMaxTokens} />
                <Row k="jev" v={status.config.jev.model} mono />
              </dl>
              <p className="mt-2 text-[12px] text-muted">
                A digest’s length goes with <code>llm.writerMaxInputChars</code> and writer max tokens: they are those of a medium digest. A short
                one reads half as much. A long one reads twice as much and may write {formatNumber(DIGEST_LENGTHS.long.room!)} tokens, or writer max
                tokens where that is more, because with less it is cut off.
              </p>
            </div>
          </div>
          <Thresholds walk={status.config.jev} selection={status.config.selection} />
        </Card>
      ) : null}
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{k}</dt>
      <dd className={mono ? 'min-w-0 text-right font-mono text-[12px] text-ink [overflow-wrap:anywhere]' : 'font-medium text-ink tabular-nums'}>{v}</dd>
    </div>
  );
}
