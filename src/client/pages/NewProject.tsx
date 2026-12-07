import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Plus, Search, Sparkles, X, Loader2, Star } from 'lucide-react';
import { api, type SeedCandidate } from '../api';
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
  Textarea,
  formatNumber,
} from '../ui';
import { EFFORT_OPTIONS, SETTINGS_INFO } from '../settingsCopy';
import type {
  ChannelCandidate,
  ProjectBrief,
  ProjectSettings,
  QuestionnaireQuestion,
  ReasoningEffort,
} from '../../shared/types';

const STEPS = ['Describe', 'Interview', 'Seeds', 'Depth'];

export function NewProjectPage() {
  const { status } = useApp();
  const [step, setStep] = useState(0);

  // step 0
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [plannerError, setPlannerError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // step 1
  const [questions, setQuestions] = useState<QuestionnaireQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [topicStatement, setTopicStatement] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [keywordDraft, setKeywordDraft] = useState('');
  const [plannerModel, setPlannerModel] = useState<string | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);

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

  const ready = status?.ready ?? false;

  // ---------------------------------------------------------------- step 0
  const generateQuestions = async () => {
    setPlannerError(null);
    setBusy('questions');
    try {
      const res = await api.questionnaire(description);
      setQuestions(res.questions);
      setKeywords(res.keywords);
      setTopicStatement(res.topicDraft);
      setPlannerModel(res.model);
      setUsedFallback(res.fallback);
      setAnswers({});
      setStep(1);
    } catch (err) {
      setPlannerError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const skipInterview = () => {
    setQuestions([]);
    setTopicStatement(description);
    setKeywords(
      description
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 3)
        .slice(0, 6),
    );
    setStep(1);
  };

  // ---------------------------------------------------------------- step 1
  const buildBrief = async () => {
    setPlannerError(null);
    setBusy('brief');
    try {
      const payload = questions.map((q) => ({
        question: q.question,
        answer: Array.isArray(answers[q.id]) ? (answers[q.id] as string[]).join(', ') : ((answers[q.id] as string) ?? ''),
      }));
      const res = await api.brief({ description, answers: payload, keywords });
      setTopicStatement(res.topicStatement);
      setExclusions(res.exclusions.join('\n'));
      setKeywords(res.keywords.length ? res.keywords : keywords);
      setPlannerModel(res.model ?? plannerModel);
      setUsedFallback(res.fallback);
    } catch (err) {
      setPlannerError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // ---------------------------------------------------------------- step 2
  const suggest = async () => {
    setSeedNote(null);
    setBusy('suggest');
    try {
      const res = await api.suggestSeeds({ description, topicStatement, keywords, limit: 24 });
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
  const create = async () => {
    setCreateError(null);
    setBusy('create');
    try {
      const brief: ProjectBrief = {
        description,
        answers: questions.map((q) => ({
          questionId: q.id,
          question: q.question,
          answer: Array.isArray(answers[q.id]) ? (answers[q.id] as string[]).join(', ') : ((answers[q.id] as string) ?? ''),
        })),
        keywords,
        topicStatement,
        exclusions: exclusions
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      };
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

      {!ready ? (
        <Callout tone="warn" title="Setup is incomplete">
          The interview and the channel search need Telegram and OpenRouter.{' '}
          <a className="text-accent underline" href="#/setup">
            Finish setup
          </a>{' '}
          — or skip the interview and fill the brief in yourself.
        </Callout>
      ) : null}

      {/* ---------------------------------------------------------- step 0 */}
      {step === 0 ? (
        <Card>
          <CardHeader title="What bubble do you want to follow?" subtitle="One or two sentences is enough — the planner turns it into a brief." />
          <div className="space-y-4 p-5">
            <Field label="Project name" required info={SETTINGS_INFO.name}>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. German fintech scene" />
            </Field>
            <Field label="Describe the bubble" required info={SETTINGS_INFO.description}>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. German-speaking Telegram channels about payments, fintech regulation and banking APIs. I care about product launches, funding and regulatory decisions — not hiring posts or memes."
              />
            </Field>
            {plannerError ? <Callout tone="bad">{plannerError}</Callout> : null}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                onClick={generateQuestions}
                loading={busy === 'questions'}
                disabled={description.trim().length < 10 || name.trim().length < 2}
                icon={<Sparkles className="h-4 w-4" />}
              >
                Generate the interview
              </Button>
              <Button variant="ghost" onClick={skipInterview} disabled={description.trim().length < 10 || name.trim().length < 2}>
                Skip, I’ll write the brief myself
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* ---------------------------------------------------------- step 1 */}
      {step === 1 ? (
        <div className="space-y-4">
          {questions.length > 0 ? (
            <Card>
              <CardHeader
                title="A few questions"
                subtitle={
                  plannerModel
                    ? `Asked by ${plannerModel}. Answers shape the topic statement and the search keywords.`
                    : 'The planner model was unreachable, so these are generic questions.'
                }
              />
              <div className="space-y-5 p-5">
                {questions.map((q) => (
                  <div key={q.id}>
                    <p className="text-[14px] font-medium text-ink">{q.question}</p>
                    {q.why ? <p className="mt-0.5 mb-2 text-[12.5px] text-muted">{q.why}</p> : null}
                    {q.kind === 'text' ? (
                      <Textarea
                        value={(answers[q.id] as string) ?? ''}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                        placeholder={q.placeholder ?? ''}
                        className="min-h-[70px]"
                      />
                    ) : q.kind === 'choice' ? (
                      <div className="flex flex-wrap gap-2">
                        {(q.options ?? []).map((opt) => {
                          const active = answers[q.id] === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                              className={`cursor-pointer rounded-full border px-3 py-1.5 text-[13px] transition ${
                                active ? 'border-accent bg-accent-soft text-accent' : 'border-rule bg-card text-muted hover:text-ink'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {(q.options ?? []).map((opt) => {
                          const list = (answers[q.id] as string[]) ?? [];
                          const active = list.includes(opt);
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                setAnswers((prev) => {
                                  const current = (prev[q.id] as string[]) ?? [];
                                  return {
                                    ...prev,
                                    [q.id]: active ? current.filter((x) => x !== opt) : [...current, opt],
                                  };
                                })
                              }
                              className={`cursor-pointer rounded-full border px-3 py-1.5 text-[13px] transition ${
                                active ? 'border-accent bg-accent-soft text-accent' : 'border-rule bg-card text-muted hover:text-ink'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
                <Button onClick={buildBrief} loading={busy === 'brief'} icon={<Sparkles className="h-4 w-4" />}>
                  Turn my answers into a brief
                </Button>
              </div>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title="The brief"
              subtitle="This is the contract the classifier and the writer are held to. Edit freely."
              action={usedFallback ? <Pill tone="warn" wrap>model unavailable — filled locally</Pill> : null}
            />
            <div className="space-y-4 p-5">
              <Field label="Topic statement" required info={SETTINGS_INFO.topicStatement}>
                <Textarea value={topicStatement} onChange={(e) => setTopicStatement(e.target.value)} className="min-h-[70px]" />
              </Field>
              <Field label="Exclusions" info={SETTINGS_INFO.exclusions} hint="One per line.">
                <Textarea
                  value={exclusions}
                  onChange={(e) => setExclusions(e.target.value)}
                  placeholder={'hiring posts\nmemes and giveaways'}
                  className="min-h-[70px]"
                />
              </Field>
              <div>
                <div className="flex items-center gap-1.5">
                  <SectionTitle>Search keywords</SectionTitle>
                  <InfoTip text={SETTINGS_INFO.keywords} label="Search keywords" />
                </div>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {keywords.map((k) => (
                    <span
                      key={k}
                      className="inline-flex items-center gap-1 rounded-full border border-rule bg-[#f7f5ef] px-2.5 py-1 text-[12.5px]"
                    >
                      {k}
                      <button
                        type="button"
                        className="cursor-pointer text-muted hover:text-bad"
                        onClick={() => setKeywords((prev) => prev.filter((x) => x !== k))}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex max-w-sm gap-2">
                  <Input
                    value={keywordDraft}
                    onChange={(e) => setKeywordDraft(e.target.value)}
                    placeholder="add a keyword"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && keywordDraft.trim()) {
                        e.preventDefault();
                        setKeywords((prev) => [...new Set([...prev, keywordDraft.trim()])]);
                        setKeywordDraft('');
                      }
                    }}
                  />
                  <Button
                    onClick={() => {
                      if (!keywordDraft.trim()) return;
                      setKeywords((prev) => [...new Set([...prev, keywordDraft.trim()])]);
                      setKeywordDraft('');
                    }}
                    icon={<Plus className="h-4 w-4" />}
                  >
                    Add
                  </Button>
                </div>
              </div>
              {plannerError ? <Callout tone="bad">{plannerError}</Callout> : null}
            </div>
          </Card>

          <div className="flex gap-2">
            <Button onClick={() => setStep(0)} icon={<ArrowLeft className="h-4 w-4" />}>
              Back
            </Button>
            <Button
              variant="primary"
              onClick={() => setStep(2)}
              disabled={topicStatement.trim().length < 5}
              icon={<ArrowRight className="h-4 w-4" />}
            >
              Choose seed channels
            </Button>
          </div>
        </div>
      ) : null}

      {/* ---------------------------------------------------------- step 2 */}
      {step === 2 ? (
        <div className="space-y-4">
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
                <Field label="Lookback window" info={SETTINGS_INFO.lookbackHours}>
                  <Select
                    value={settings.lookbackHours}
                    onChange={(e) => setSettings((s) => ({ ...s, lookbackHours: Number(e.target.value) }))}
                  >
                    <option value={24}>Last 24 hours</option>
                    <option value={48}>Last 2 days</option>
                    <option value={72}>Last 3 days</option>
                    <option value={168}>Last 7 days</option>
                    <option value={336}>Last 14 days</option>
                  </Select>
                </Field>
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

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Digest language" info={SETTINGS_INFO.language}>
                  <Select
                    value={settings.language}
                    onChange={(e) => setSettings((s) => ({ ...s, language: e.target.value }))}
                  >
                    <option value="auto">auto</option>
                    <option value="en">English</option>
                    <option value="ru">Russian</option>
                    <option value="de">German</option>
                    <option value="fr">French</option>
                    <option value="es">Spanish</option>
                  </Select>
                </Field>
                <Field label="Model effort" info={SETTINGS_INFO.reasoningEffort}>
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

export function Busy({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-muted">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      {label}
    </span>
  );
}
