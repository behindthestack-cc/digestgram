import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Search, Sparkles, X, Star } from 'lucide-react';
import { api, paidCost, type SeedCandidate } from '../api';
import { navigate, useApp } from '../App';
import {
  Button,
  Callout,
  Card,
  CardHeader,
  Field,
  InfoTip,
  Input,
  Pill,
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
import { WalkTopicFields } from '../walkTopic/WalkTopicFields';
import { WalkTopicLater } from '../walkTopic/WalkTopicLater';
import { WalkTopicOffer } from '../walkTopic/WalkTopicOffer';
import { useWalkTopicOffer } from '../walkTopic/useWalkTopicOffer';
import { walkTopicToSave } from '../../shared/walkTopic';
import { scopeApi } from '../scopeCheck/api';
import { SeedsFromCheck } from '../scopeCheck/SeedsFromCheck';
import type { SeedWithMatches } from '../../shared/wayOut';
import { EFFORT_OPTIONS, SETTINGS_INFO, WRITER_EFFORT_HINT } from '../settingsCopy';
import type {
  ChannelCandidate,
  ProjectSettings,
  ReasoningEffort,
} from '../../shared/types';

const STEPS = ['Describe', 'Interview', 'Seeds', 'Settings & sample'];

export function NewProjectPage({ check }: { /** A scope check found too little: its question fills the start in (#149). */ check?: string }) {
  const { status } = useApp();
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
  const [spendUsd, setSpendUsd] = useState(0);
  const [roundError, setRoundError] = useState<string | null>(null);
  const [retry, setRetry] = useState<{ rounds: RoundRecord[]; action: RoundAction } | null>(null);

  // step 2
  const [suggestions, setSuggestions] = useState<SeedCandidate[]>([]);
  const [searchResults, setSearchResults] = useState<ChannelCandidate[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState<Map<string, ChannelCandidate>>(new Map());
  const [seedNote, setSeedNote] = useState<string | null>(null);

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

  const walk = useWalkTopicOffer((usd) => setSpendUsd((spent) => spent + usd));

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
      setSpendUsd(found.costUsd);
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
    setSpendUsd(0);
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
      setSpendUsd((spent) => spent + res.costUsd);
      if (res.done) {
        setSummary(res.summary);
        setBuiltWithoutPlanner(res.builtWithoutPlanner);
        setSettings((s) => ({ ...s, language: res.summary.language }));
        void walk.ask(description, lookup, res.summary);
      }
      setAnswered([...answered, recordCorrection(correction)]);
    } catch (err) {
      setSpendUsd((spent) => spent + paidCost(err));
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
      setSpendUsd((spent) => spent + res.costUsd);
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
      setSpendUsd((spent) => spent + paidCost(err));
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
  const suggest = async () => {
    setSeedNote(null);
    setBusy('suggest');
    try {
      const topic = summary ? seedTopic(summary, walk.walkTopic) : null;
      const res = await api.suggestSeeds({
        description,
        topicStatement: topic?.topicStatement || description,
        keywords: summary?.keywords ?? [],
        coverage: topic?.coverage,
        channels: lookup?.channels,
        limit: 24,
      });
      setSuggestions(res.candidates);
      if (res.candidates.length === 0) {
        setSeedNote('Telegram search found nothing for these keywords. Try the manual search below.');
      } else {
        // The planner returns 4-7 hubs; select all of them, keeping anything already picked.
        const recommended = res.candidates.filter((c) => c.recommended);
        if (recommended.length) {
          const next = new Map(selected);
          for (const c of recommended) next.set(c.tgId, c);
          setSelected(next);
          setSeedNote(
            `Selected ${recommended.length} suggested hub${recommended.length === 1 ? '' : 's'} — add or remove freely.`,
          );
        } else {
          setSeedNote('No clear hubs among these results. Pick the seeds yourself or search manually.');
        }
      }
    } catch (err) {
      setSeedNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) return;
    setBusy('search');
    try {
      const res = await api.searchChannels(searchQuery.trim(), 20);
      setSearchResults(res.results);
      if (res.results.length === 0) setSeedNote(`No public channels found for “${searchQuery}”.`);
      else setSeedNote(null);
    } catch (err) {
      setSeedNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const toggle = (c: ChannelCandidate) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(c.tgId)) next.delete(c.tgId);
      else next.set(c.tgId, c);
      return next;
    });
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
      setSpendUsd((v) => v + res.costUsd);
    } catch (err) {
      // Nothing shown matches the brief now; Regenerate stays enabled, and a paid answer still counts.
      setSample(null);
      setSampleError((err as Error).message);
      setSpendUsd((v) => v + paidCost(err));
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

      {!ready ? (
        <Callout tone="warn" title="Setup is incomplete">
          The interview and the channel search need Telegram and OpenRouter.{' '}
          <a className="text-accent underline" href="#/setup">
            Finish setup
          </a>{' '}
        </Callout>
      ) : null}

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
          {lookup ? <LookupPanel lookup={lookup} spendUsd={spendUsd} /> : null}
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
              action={
                <Button size="sm" onClick={suggest} loading={busy === 'suggest'} icon={<Sparkles className="h-3.5 w-3.5" />}>
                  Suggest from the brief
                </Button>
              }
            />
            <div className="space-y-4 p-5">
              <form onSubmit={search} className="flex gap-2">
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Telegram for a channel name or topic…"
                  aria-label="Search Telegram for a channel"
                />
                <Button type="submit" loading={busy === 'search'} icon={<Search className="h-4 w-4" />}>
                  Search
                </Button>
              </form>
              <p className="flex items-start gap-1.5 text-[12.5px] leading-relaxed text-muted">
                <InfoTip text={SETTINGS_INFO.seeds} label="Seed channels" />
                {SETTINGS_INFO.seeds}
              </p>

              {seedNote ? <Callout tone="warn">{seedNote}</Callout> : null}

              {selected.size > 0 ? (
                <div>
                  <SectionTitle>Selected ({selected.size})</SectionTitle>
                  <div className="flex flex-wrap gap-1.5">
                    {[...selected.values()].map((c) => (
                      <span
                        key={c.tgId}
                        className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-2.5 py-1 text-[12.5px] text-accent"
                      >
                        {c.username ? `@${c.username}` : c.title}
                        <button type="button" className="cursor-pointer hover:text-bad" onClick={() => toggle(c)}>
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {suggestions.length > 0 ? (
                <div>
                  <SectionTitle>Suggested from your keywords</SectionTitle>
                  <div className="grid gap-2">
                    {suggestions.map((c) => (
                      <ChannelRow key={c.tgId} channel={c} selected={selected.has(c.tgId)} onToggle={() => toggle(c)} />
                    ))}
                  </div>
                </div>
              ) : null}

              {searchResults.length > 0 ? (
                <div>
                  <SectionTitle>Search results</SectionTitle>
                  <div className="grid gap-2">
                    {searchResults.map((c) => (
                      <ChannelRow key={c.tgId} channel={c} selected={selected.has(c.tgId)} onToggle={() => toggle(c)} />
                    ))}
                  </div>
                </div>
              ) : null}

              {suggestions.length === 0 && searchResults.length === 0 ? (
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
                <Field label="Posts per channel" info={SETTINGS_INFO.postsPerChannel}>
                  <Input
                    type="number"
                    min={10}
                    max={400}
                    value={settings.postsPerChannel}
                    onChange={(e) => setSettings((s) => ({ ...s, postsPerChannel: Number(e.target.value) }))}
                  />
                </Field>
                <Field label="Similar per channel" info={SETTINGS_INFO.maxSimilarPerChannel}>
                  <Input
                    type="number"
                    min={1}
                    max={50}
                    value={settings.maxSimilarPerChannel}
                    onChange={(e) => setSettings((s) => ({ ...s, maxSimilarPerChannel: Number(e.target.value) }))}
                  />
                </Field>
                <Field label="Max channels" info={SETTINGS_INFO.maxChannelsTotal}>
                  <Input
                    type="number"
                    min={1}
                    max={300}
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
                <Field label="Model effort" info={SETTINGS_INFO.reasoningEffort} hint={WRITER_EFFORT_HINT}>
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
            spendUsd={spendUsd}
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

function ChannelRow({
  channel,
  selected,
  onToggle,
}: {
  channel: ChannelCandidate & { recommended?: boolean; reason?: string };
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex w-full cursor-pointer items-start gap-3 rounded-md border p-3 text-left transition ${
        selected ? 'border-accent bg-accent-soft/60' : 'border-rule bg-card hover:border-[#cfcabd]'
      }`}
    >
      <span
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
          selected ? 'border-accent bg-accent text-white' : 'border-rule'
        }`}
      >
        {selected ? <Check className="h-3 w-3" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-ink">{channel.title}</span>
          {channel.username ? <span className="font-mono text-[12px] text-muted">@{channel.username}</span> : null}
          {channel.verified ? <Pill tone="ok">verified</Pill> : null}
          {channel.recommended ? (
            <Pill tone="accent">
              <Star className="h-3 w-3" /> suggested
            </Pill>
          ) : null}
        </span>
        {channel.about ? <span className="mt-1 line-clamp-2 block text-[12.5px] text-muted">{channel.about}</span> : null}
        {channel.reason ? <span className="mt-1 block text-[12.5px] text-accent">{channel.reason}</span> : null}
      </span>
      <span className="shrink-0 text-right text-[12px] text-muted tabular-nums">
        {channel.participants ? `${formatNumber(channel.participants)} subs` : ''}
      </span>
    </button>
  );
}
