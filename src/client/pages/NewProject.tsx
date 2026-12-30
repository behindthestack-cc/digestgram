import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { api, paidCost } from '../api';
import { useApp } from '../appState';
import { useClaudeName } from '../claudeModels';
import { navigate } from '../navigation/route';
import {
  Button,
  Callout,
  Card,
  CardHeader,
  Field,
  Input,
  SectionTitle,
  Select,
  Stepper,
  formatNumber,
} from '../ui';
import { AnsweredRounds, DescribeStep, InterviewSummaryEditor, LookupPanel, OpenRound, RoundBusy, RoundFailure } from '../Interview';
import { correctionUsed, recordCorrection, recordRound, seedTopic, skippedSummary, summaryBrief, wizardBrief, type AnswerDraft } from '../../shared/interviewAnswers';
import type { InterviewSummary, LookupResult, RoundAction, RoundQuestion, RoundRecord, SampleResponse } from '../../shared/planner';
import { LanguageAndLookback } from '../SettingsStepFields';
import { SamplePanel } from '../SamplePanel';
import { SeedPicker, SetupIncomplete, SuggestButton, useSeedPicker } from '../seeds/SeedPicker';
import { WalkTopicFields } from '../walkTopic/WalkTopicFields';
import { WalkTopicLater } from '../walkTopic/WalkTopicLater';
import { WalkTopicOffer } from '../walkTopic/WalkTopicOffer';
import { useWalkTopicOffer } from '../walkTopic/useWalkTopicOffer';
import { walkTopicToSave } from '../../shared/walkTopic';
import { NUMBER_SETTINGS } from '../../shared/projectLimits';
import { scopeApi } from '../scopeCheck/api';
import { SeedsFromCheck } from '../scopeCheck/SeedsFromCheck';
import type { SeedWithMatches } from '../../shared/wayOut';
import { EFFORT_OPTIONS, SETTINGS_INFO, writerEffortHint } from '../settingsCopy';
import type {
  ProjectSettings,
  ReasoningEffort,
} from '../../shared/types';
import { addSpent, spentOf, type Spent } from '../../shared/subscription';

const STEPS = ['Describe', 'Interview', 'Seeds', 'Settings & sample'];

export function NewProjectPage({ check }: { /** A scope check found too little: its question fills the start in (#149). */ check?: string }) {
  const { status } = useApp();
  const claudeWriter = useClaudeName()('writer');
  const [step, setStep] = useState(0);

  // step 0
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [plannerError, setPlannerError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // step 1
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [answered, setAnswered] = useState<RoundRecord[]>([]);
  const [open, setOpen] = useState<{ round: number; questions: RoundQuestion[] } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, AnswerDraft>>({});
  const [note, setNote] = useState('');
  /** The interview summary as the user edits it. */
  const [summary, setSummary] = useState<InterviewSummary | null>(null);
  const [builtWithoutPlanner, setBuiltWithoutPlanner] = useState(false);
  const [spend, setSpend] = useState<Spent>({ costUsd: 0 });
  const spent = (more: Spent) => setSpend((so) => addSpent(so, more));
  const [roundError, setRoundError] = useState<string | null>(null);
  const [retry, setRetry] = useState<{ rounds: RoundRecord[]; action: RoundAction } | null>(null);

  // step 2
  const picker = useSeedPicker();
  const { selected, setSelected } = picker;

  // step 3
  const [settings, setSettings] = useState<ProjectSettings>({
    depth: 1,
    lookbackHours: status?.config.crawl.lookbackHours ?? 168,
    postsPerChannel: status?.config.crawl.postsPerChannel ?? 100,
    maxChannelsTotal: status?.config.crawl.maxChannelsTotal ?? 60,
    maxSimilarPerChannel: status?.config.crawl.maxSimilarPerChannel ?? 12,
    language: 'auto',
    reasoningEffort: status?.config.llm.reasoningEffort ?? 'low',
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [sample, setSample] = useState<SampleResponse | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  /** What the shown sample was written from; Regenerate is enabled again once this no longer matches. */
  const [sampleKey, setSampleKey] = useState<string | null>(null);

  const walk = useWalkTopicOffer(spent);

  const [fromCheck, setFromCheck] = useState<SeedWithMatches[] | null>(null);
  useEffect(() => {
    if (!check) return;
    let over = false;
    scopeApi.prefill(check).then(
      ({ prefill }) => {
        if (over || prefill.way !== 'collection') return;
        const made = skippedSummary(prefill.topicStatement);
        setName(prefill.name);
        setDescription(prefill.question);
        setSummary(made);
        setSettings((s) => ({ ...s, language: made.language }));
        setSelected(new Map(prefill.seeds.map(({ matching: _, ...c }) => [c.tgId, { ...c, verified: false }])));
        setFromCheck(prefill.seeds);
        setStep(1);
      },
      // The check is gone: the start is empty, as it always is.
      () => {},
    );
    return () => {
      over = true;
    };
  }, [check]);

  const ready = status?.ready ?? false;

  // ---------------------------------------------------------------- step 0
  const startInterview = async () => {
    setPlannerError(null);
    setBusy('lookup');
    try {
      const found = await api.lookup(description);
      setLookup(found);
      setSpend(spentOf(found));
      setAnswered([]);
      setOpen(null);
      setDrafts({});
      setNote('');
      setSummary(null);
      setBuiltWithoutPlanner(false);
      setRoundError(null);
      setStep(1);
      walk.reset();
      await callRound(found, [], 'next');
    } catch (err) {
      setPlannerError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /** "Skip, I'll write the brief myself": the editable summary, prefilled from the description, with no planner calls. */
  const skipInterview = () => {
    const blank = skippedSummary(description);
    setPlannerError(null);
    setLookup(null);
    setSpend({ costUsd: 0 });
    setAnswered([]);
    setOpen(null);
    setDrafts({});
    setNote('');
    setRoundError(null);
    setSummary(blank);
    setBuiltWithoutPlanner(false);
    walk.reset();
    setSettings((s) => ({ ...s, language: blank.language }));
    setStep(1);
  };

  // ---------------------------------------------------------------- step 1
  /** "Not quite: …": the one correction round, from the edited summary. It is recorded in the rounds, which both hides the box and makes the server refuse a second one. */
  const correct = async (correction: string) => {
    if (!lookup || !summary) return;
    setRoundError(null);
    setBusy('correct');
    try {
      const res = await api.round({ description, lookup, rounds: answered, action: 'correct', correction, summary });
      spent(res);
      if (res.done) {
        setSummary(res.summary);
        setBuiltWithoutPlanner(res.builtWithoutPlanner);
        setSettings((s) => ({ ...s, language: res.summary.language }));
        void walk.ask(description, lookup, res.summary);
      }
      setAnswered([...answered, recordCorrection(correction)]);
    } catch (err) {
      spent(paidCost(err));
      setRoundError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /** One call of the stateless round endpoint, for "Next round", "Good enough" and Retry. A failure keeps the interview and offers Retry. */
  const callRound = async (found: LookupResult, rounds: RoundRecord[], action: RoundAction) => {
    setRoundError(null);
    setRetry({ rounds, action });
    setBusy('round');
    try {
      const res = await api.round({ description, lookup: found, rounds, action });
      spent(res);
      setAnswered(rounds);
      setDrafts({});
      setNote('');
      setRetry(null);
      if (res.done) {
        setOpen(null);
        setSummary(res.summary);
        setBuiltWithoutPlanner(res.builtWithoutPlanner);
        setSettings((s) => ({ ...s, language: res.summary.language }));
        void walk.ask(description, found, res.summary);
      } else {
        setOpen({ round: res.round, questions: res.questions });
      }
    } catch (err) {
      spent(paidCost(err));
      setRoundError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const nextRound = () => {
    if (!lookup || !open) return;
    void callRound(lookup, [...answered, recordRound(open.questions, drafts, note, open.round)], 'next');
  };

  const goodEnough = () => {
    if (!lookup) return;
    const rounds = open ? [...answered, recordRound(open.questions, drafts, note, open.round)] : answered;
    void callRound(lookup, rounds, 'good_enough');
  };

  // ---------------------------------------------------------------- step 2
  const suggest = () => {
    const topic = summary ? seedTopic(summary, walk.walkTopic) : null;
    void picker.suggest(
      {
        description,
        topicStatement: topic?.topicStatement || description,
        keywords: summary?.keywords ?? [],
        coverage: topic?.coverage,
        channels: lookup?.channels,
        lookbackHours: settings.lookbackHours,
      },
      true,
      'The brief has no keywords yet. Add some in the step before, or search by hand below.',
    );
  };

  // ---------------------------------------------------------------- step 3
  const currentSampleKey = summary
    ? JSON.stringify([summaryBrief(summary), [...selected.keys()], settings.language, settings.reasoningEffort])
    : '';
  const writeSample = async () => {
    if (!summary || selected.size === 0) return;
    const key = currentSampleKey;
    setSampleError(null);
    setSampleLoading(true);
    try {
      const res = await api.sample({
        brief: { ...summaryBrief(summary), description },
        seeds: [...selected.values()].map((c) => ({ tgId: c.tgId, username: c.username, title: c.title, participants: c.participants })),
        language: settings.language,
        reasoningEffort: settings.reasoningEffort,
      });
      setSample(res);
      setSampleKey(key);
      spent(res);
    } catch (err) {
      // Nothing shown matches the brief now; Regenerate stays enabled, and a paid answer still counts.
      setSample(null);
      setSampleError((err as Error).message);
      spent(paidCost(err));
    } finally {
      setSampleLoading(false);
    }
  };
  // The sample is written once when the step is reached; Regenerate does it again after an edit.
  useEffect(() => {
    if (step === 3 && sampleKey === null) void writeSample();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const create = async () => {
    setCreateError(null);
    setBusy('create');
    try {
      if (!summary) return;
      const brief = wizardBrief(summary, description, answered);
      const res = await api.createProject({
        name: name.trim(),
        brief,
        seeds: [...selected.values()].map((c) => ({
          tgId: c.tgId,
          username: c.username,
          title: c.title,
          participants: c.participants,
        })),
        settings,
        walkTopic: walkTopicToSave(walk.walkTopic),
      });
      navigate(`project/${res.project.id}`);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const estimate = useMemo(() => {
    const seeds = selected.size || 1;
    const per = settings.maxSimilarPerChannel;
    const cap = settings.maxChannelsTotal;
    const rows = [{ depth: 0, max: seeds }];
    let total = seeds;
    for (let d = 1; d <= 3; d++) {
      const next = Math.min(cap, total * per);
      rows.push({ depth: d, max: next });
      total = next;
      if (total >= cap) break;
    }
    return { rows, cap };
  }, [selected.size, settings.maxSimilarPerChannel, settings.maxChannelsTotal]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">New project</h1>
        <p className="mt-1 text-[13.5px] text-muted">
          Describe the bubble, answer a few questions, pick the channels to start from and choose how far to walk.
        </p>
      </header>

      <Stepper steps={STEPS} current={step} />

      {fromCheck && step < 3 ? <SeedsFromCheck seeds={fromCheck} /> : null}

      {!ready ? <SetupIncomplete /> : null}

      {/* ---------------------------------------------------------- step 0 */}
      {step === 0 ? (
        <DescribeStep
          name={name}
          description={description}
          busy={busy === 'lookup'}
          error={plannerError}
          onName={setName}
          onDescription={setDescription}
          onStart={startInterview}
          onSkip={skipInterview}
        />
      ) : null}

      {/* ---------------------------------------------------------- step 1 */}
      {step === 1 ? (
        <div className="space-y-4">
          {lookup ? <LookupPanel lookup={lookup} spendUsd={spend.costUsd} spendTokens={spend.subscriptionTokens} /> : null}
          <AnsweredRounds rounds={answered} />

          {open ? (
            <OpenRound
              round={open.round}
              questions={open.questions}
              drafts={drafts}
              note={note}
              busy={busy === 'round'}
              onDraft={(id, d) => setDrafts((prev) => ({ ...prev, [id]: d }))}
              onNote={setNote}
              onNext={nextRound}
              onGoodEnough={goodEnough}
            />
          ) : null}

          {roundError && !summary ? (
            <RoundFailure
              message={roundError}
              busy={busy === 'round'}
              onRetry={() => lookup && retry && void callRound(lookup, retry.rounds, retry.action)}
              onGoodEnough={goodEnough}
            />
          ) : null}

          {!open && !roundError && !summary && busy === 'round' ? <RoundBusy action={retry?.action ?? 'next'} /> : null}

          {summary ? (
            <InterviewSummaryEditor
              summary={summary}
              builtWithoutPlanner={builtWithoutPlanner}
              correctionUsed={correctionUsed(answered)}
              busy={busy === 'correct'}
              onChange={setSummary}
              onCorrect={lookup ? (text) => void correct(text) : undefined}
              onConfirm={() => setStep(2)}
            >
              {walk.offer ? <WalkTopicOffer offer={walk.offer} onUse={walk.use} onRefuse={walk.refuse} /> : null}
              <WalkTopicFields value={walk.walkTopic} onChange={walk.setWalkTopic} />
            </InterviewSummaryEditor>
          ) : null}
          {roundError && summary ? <Callout tone="bad">{roundError}</Callout> : null}

          <div className="flex gap-2">
            <Button onClick={() => setStep(0)} icon={<ArrowLeft className="h-4 w-4" />}>
              Back
            </Button>
          </div>
        </div>
      ) : null}

      {/* ---------------------------------------------------------- step 2 */}
      {step === 2 ? (
        <div className="space-y-4">
          <WalkTopicLater walk={walk} />
          <Card>
            <CardHeader
              title="Seed channels"
              subtitle="Where the walk starts."
              action={<SuggestButton picker={picker} onClick={suggest} />}
            />
            <div className="space-y-4 p-5">
              <SeedPicker picker={picker} />

              {picker.suggestions.length === 0 && picker.results.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted">
                  Nothing here yet. Use “Suggest from the brief” or search manually.
                </p>
              ) : null}
            </div>
          </Card>

          <div className="flex gap-2">
            <Button onClick={() => setStep(1)} icon={<ArrowLeft className="h-4 w-4" />}>
              Back
            </Button>
            <Button
              variant="primary"
              onClick={() => setStep(3)}
              disabled={selected.size === 0}
              icon={<ArrowRight className="h-4 w-4" />}
            >
              Set the depth ({selected.size} seed{selected.size === 1 ? '' : 's'})
            </Button>
          </div>
        </div>
      ) : null}

      {/* ---------------------------------------------------------- step 3 */}
      {step === 3 ? (
        <div className="space-y-4">
          <WalkTopicLater walk={walk} />
          <Card>
            <CardHeader title="How deep should the walk go?" subtitle="Each level adds the similar channels of the channels that survived filtering." />
            <div className="space-y-5 p-5">
              <div className="grid gap-2 sm:grid-cols-4">
                {[0, 1, 2, 3].map((d) => {
                  const active = settings.depth === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSettings((s) => ({ ...s, depth: d }))}
                      className={`cursor-pointer rounded-md border p-3 text-left transition ${
                        active ? 'border-accent bg-accent-soft' : 'border-rule bg-card hover:border-[#cfcabd]'
                      }`}
                    >
                      <p className="text-[14px] font-semibold text-ink">
                        Depth {d}
                        {d === 0 ? ' · seeds only' : d === 1 ? ' · one hop' : ` · ${d} hops`}
                      </p>
                      <p className="mt-1 text-[12.5px] text-muted">
                        {d === 0
                          ? 'Only the channels you picked.'
                          : d === 1
                            ? 'Adds each seed’s similar channels.'
                            : 'Walks one more hop from the survivors.'}
                      </p>
                    </button>
                  );
                })}
              </div>

              <Callout tone="neutral" title="The gate keeps the walk honest">
                Before a channel’s similar channels are requested, its posts must survive the deterministic prefilter and
                the Jev classifier. Channels that fail are not expanded, so dead ends do not multiply.
              </Callout>

              <div className="rounded-md border border-rule bg-[#f7f5ef] p-4">
                <SectionTitle>Worst case for these settings</SectionTitle>
                <div className="flex flex-wrap items-end gap-6">
                  {estimate.rows.map((r) => (
                    <div key={r.depth}>
                      <p className="text-[11.5px] text-muted">depth {r.depth}</p>
                      <p className="text-[18px] font-semibold text-ink tabular-nums">≤ {formatNumber(r.max)}</p>
                    </div>
                  ))}
                  <p className="text-[12.5px] text-muted">capped at {estimate.cap} channels per run</p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label={NUMBER_SETTINGS.postsPerChannel.label} info={SETTINGS_INFO.postsPerChannel}>
                  <Input
                    type="number"
                    min={NUMBER_SETTINGS.postsPerChannel.min}
                    max={NUMBER_SETTINGS.postsPerChannel.max}
                    value={settings.postsPerChannel}
                    onChange={(e) => setSettings((s) => ({ ...s, postsPerChannel: Number(e.target.value) }))}
                  />
                </Field>
                <Field label={NUMBER_SETTINGS.maxSimilarPerChannel.label} info={SETTINGS_INFO.maxSimilarPerChannel}>
                  <Input
                    type="number"
                    min={NUMBER_SETTINGS.maxSimilarPerChannel.min}
                    max={NUMBER_SETTINGS.maxSimilarPerChannel.max}
                    value={settings.maxSimilarPerChannel}
                    onChange={(e) => setSettings((s) => ({ ...s, maxSimilarPerChannel: Number(e.target.value) }))}
                  />
                </Field>
                <Field label={NUMBER_SETTINGS.maxChannelsTotal.label} info={SETTINGS_INFO.maxChannelsTotal}>
                  <Input
                    type="number"
                    min={NUMBER_SETTINGS.maxChannelsTotal.min}
                    max={NUMBER_SETTINGS.maxChannelsTotal.max}
                    value={settings.maxChannelsTotal}
                    onChange={(e) => setSettings((s) => ({ ...s, maxChannelsTotal: Number(e.target.value) }))}
                  />
                </Field>
              </div>

              {summary ? (
                <LanguageAndLookback
                  language={settings.language}
                  lookbackHours={settings.lookbackHours}
                  defaultLookbackHours={status?.config.crawl.lookbackHours ?? 168}
                  brief={summaryBrief(summary)}
                  onLanguage={(language) => setSettings((s) => ({ ...s, language }))}
                  onLookback={(lookbackHours) => setSettings((s) => ({ ...s, lookbackHours }))}
                />
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Model effort" info={SETTINGS_INFO.reasoningEffort} hint={writerEffortHint(claudeWriter)}>
                  <Select
                    value={settings.reasoningEffort ?? 'low'}
                    onChange={(e) => setSettings((s) => ({ ...s, reasoningEffort: e.target.value as ReasoningEffort }))}
                  >
                    {EFFORT_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label} — {o.note}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              {createError ? <Callout tone="bad">{createError}</Callout> : null}
            </div>
          </Card>

          <SamplePanel
            sample={sample}
            loading={sampleLoading}
            error={sampleError}
            canRegenerate={sampleKey !== currentSampleKey}
            spendUsd={spend.costUsd}
            spendTokens={spend.subscriptionTokens}
            onRegenerate={writeSample}
          />

          <div className="flex gap-2">
            <Button onClick={() => setStep(2)} icon={<ArrowLeft className="h-4 w-4" />}>
              Back
            </Button>
            <Button variant="primary" onClick={create} loading={busy === 'create'} icon={<Check className="h-4 w-4" />}>
              Create project
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
