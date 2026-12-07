import React, { useCallback, useEffect, useState } from 'react';
import { Trash2, ArrowRight, ArrowLeft, BookOpen, Pencil, RefreshCw } from 'lucide-react';
import { api } from '../api';
import type { Project, ProjectBrief } from '../../shared/types';
import { navigate, useApp } from '../App';
import { RunNow } from '../RunNow';
import { BriefEditor } from '../BriefEditor';
import {
  Button,
  Callout,
  Card,
  CardHeader,
  Field,
  InlineList,
  Input,
  Pill,
  SectionTitle,
  Select,
  Spinner,
  formatDateTime,
  formatDuration,
  formatNumber,
  formatUsd,
} from '../ui';
import { LanguageSelect } from '../LanguageSelect';
import { briefFilterRules } from '../../shared/brief';
import { EFFORT_OPTIONS, SETTINGS_INFO, WINDOW_OPTIONS } from '../settingsCopy';
import type { DigestSummary, ReasoningEffort, RunSummary } from '../../shared/types';

export function ProjectPage({ id }: { id: string }) {
  const { status } = useApp();
  const [project, setProject] = useState<Project | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [digests, setDigests] = useState<DigestSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingBrief, setEditingBrief] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.project(id);
      setProject(res.project);
      setRuns(res.runs);
      setDigests(res.digests);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const start = async (lookbackHours: number) => {
    setStarting(true);
    setError(null);
    try {
      const res = await api.startRun(id, lookbackHours);
      navigate(`run/${res.runId}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const patchSettings = async (patch: Partial<Project['settings']>) => {
    if (!project) return;
    setSaving(true);
    try {
      const res = await api.updateProject(project.id, { settings: { ...project.settings, ...patch } });
      setProject(res.project);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const saveBrief = async (brief: ProjectBrief) => {
    if (!project) return;
    setSaving(true);
    try {
      const res = await api.updateProject(project.id, { brief });
      setProject(res.project);
      setEditingBrief(false);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!project) return;
    if (!window.confirm(`Delete “${project.name}” with all its runs and digests?`)) return;
    await api.deleteProject(project.id);
    navigate('projects');
  };

  if (error && !project) return <Callout tone="bad">{error}</Callout>;
  if (!project) return <Spinner />;

  const running = runs.find((r) => r.status === 'running');

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => navigate('projects')}
            className="mb-1 flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted hover:text-accent"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> all projects
          </button>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">{project.name}</h1>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={remove} icon={<Trash2 className="h-4 w-4" />}>
            Delete
          </Button>
          <RunNow
            key={project.settings.lookbackHours}
            lookbackHours={project.settings.lookbackHours}
            onStart={(hours) => void start(hours)}
            loading={starting}
            disabled={!status?.ready}
            running={Boolean(running)}
          />
        </div>
      </header>

      {error ? <Callout tone="bad">{error}</Callout> : null}
      {status && !status.ready ? (
        <Callout tone="warn" title="Setup is incomplete">
          <a className="text-accent underline" href="#/setup">
            Finish the setup wizard
          </a>{' '}
          before starting a run.
        </Callout>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Brief"
            subtitle="What the classifier and the writer are held to."
            action={
              editingBrief ? null : (
                <Button size="sm" variant="ghost" onClick={() => setEditingBrief(true)} icon={<Pencil className="h-3.5 w-3.5" />}>
                  Edit brief
                </Button>
              )
            }
          />
          {editingBrief ? (
            <div className="p-5">
              <BriefEditor brief={project.brief} language={project.settings.language} saving={saving} onSave={(b) => void saveBrief(b)} onCancel={() => setEditingBrief(false)} />
            </div>
          ) : (
          <div className="space-y-4 p-5">
            <div>
              <SectionTitle>Topic statement</SectionTitle>
              <p className="text-[13.5px] text-ink/90">{project.brief.topicStatement || '—'}</p>
            </div>
            {briefFilterRules(project.brief).length > 0 ? (
              <div>
                <SectionTitle>Filter rules</SectionTitle>
                <ul className="list-disc pl-4 text-[13.5px] text-ink/90">
                  {briefFilterRules(project.brief).map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {project.brief.keywords.length > 0 ? (
              <div>
                <SectionTitle>Keywords</SectionTitle>
                <InlineList items={project.brief.keywords} />
              </div>
            ) : null}
            <div>
              <SectionTitle>Seed channels ({project.seeds.length})</SectionTitle>
              <div className="flex flex-wrap gap-1.5">
                {project.seeds.map((s) => (
                  <a
                    key={s.tgId}
                    href={s.username ? `https://t.me/${s.username}` : undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded border border-rule bg-[#f7f5ef] px-2 py-1 text-[12.5px] text-ink hover:border-accent"
                  >
                    {s.username ? `@${s.username}` : s.title}
                    {s.participants ? <span className="ml-1.5 text-muted">{formatNumber(s.participants)}</span> : null}
                  </a>
                ))}
              </div>
            </div>
          </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Walk settings" subtitle={saving ? 'Saving…' : 'Applies to the next run.'} />
          <div className="space-y-4 p-5">
            <Field label="Depth" info={SETTINGS_INFO.depth}>
              <Select
                value={project.settings.depth}
                onChange={(e) => void patchSettings({ depth: Number(e.target.value) })}
              >
                <option value={0}>0 · seeds only</option>
                <option value={1}>1 · one hop</option>
                <option value={2}>2 · two hops</option>
                <option value={3}>3 · three hops</option>
              </Select>
            </Field>
            <Field label="Lookback window" info={SETTINGS_INFO.lookbackHours}>
              <Select
                value={project.settings.lookbackHours}
                onChange={(e) => void patchSettings({ lookbackHours: Number(e.target.value) })}
              >
                {WINDOW_OPTIONS.map((o) => (
                  <option key={o.hours} value={o.hours}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Posts per channel" info={SETTINGS_INFO.postsPerChannel}>
              <Input
                type="number"
                min={10}
                max={400}
                defaultValue={project.settings.postsPerChannel}
                onBlur={(e) => void patchSettings({ postsPerChannel: Number(e.target.value) })}
              />
            </Field>
            <Field label="Max channels" info={SETTINGS_INFO.maxChannelsTotal}>
              <Input
                type="number"
                min={1}
                max={300}
                defaultValue={project.settings.maxChannelsTotal}
                onBlur={(e) => void patchSettings({ maxChannelsTotal: Number(e.target.value) })}
              />
            </Field>
            <Field label="Similar per channel" info={SETTINGS_INFO.maxSimilarPerChannel}>
              <Input
                type="number"
                min={1}
                max={50}
                defaultValue={project.settings.maxSimilarPerChannel}
                onBlur={(e) => void patchSettings({ maxSimilarPerChannel: Number(e.target.value) })}
              />
            </Field>
            <Field label="Digest language" info={SETTINGS_INFO.language}>
              <LanguageSelect value={project.settings.language} onChange={(language) => void patchSettings({ language })} />
            </Field>
            <Field
              label="Model effort"
              info={SETTINGS_INFO.reasoningEffort}
              hint={
                project.settings.reasoningEffort
                  ? undefined
                  : `Not set for this project — the global default (${status?.config.llm.reasoningEffort ?? 'low'}) applies.`
              }
            >
              <Select
                value={project.settings.reasoningEffort ?? status?.config.llm.reasoningEffort ?? 'low'}
                onChange={(e) => void patchSettings({ reasoningEffort: e.target.value as ReasoningEffort })}
              >
                {EFFORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label} — {o.note}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Runs"
          subtitle="Each run walks the bubble, filters, writes and stores a digest."
          action={
            <Button size="sm" variant="ghost" onClick={() => void load()} icon={<RefreshCw className="h-3.5 w-3.5" />}>
              Refresh
            </Button>
          }
        />
        {runs.length === 0 ? (
          <p className="px-5 py-8 text-center text-[13px] text-muted">No runs yet.</p>
        ) : (
          <div className="divide-y divide-rule">
            {runs.map((r) => (
              <a
                key={r.id}
                href={`#/run/${r.id}`}
                className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-[#f7f5ef]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <RunStatus status={r.status} />
                    <span className="text-[13.5px] text-ink">{formatDateTime(r.createdAt)}</span>
                    {r.digestId ? <Pill tone="ok">digest</Pill> : null}
                  </div>
                  <p className="mt-1 text-[12.5px] text-muted">
                    {formatNumber(r.stats.funnel.channelsFetched)} channels · {formatNumber(r.stats.funnel.postsFetched)}{' '}
                    posts read → {formatNumber(r.stats.funnel.postsInDigest)} in digest · {formatUsd(r.stats.cost.totalUsd)}
                    {r.stats.durationMs ? ` · ${formatDuration(r.stats.durationMs)}` : ''}
                  </p>
                  {r.error ? <p className="mt-1 text-[12.5px] text-bad">{r.error}</p> : null}
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted" />
              </a>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Digests" subtitle="Reopen any of them — they are stored as documents." />
        {digests.length === 0 ? (
          <p className="px-5 py-8 text-center text-[13px] text-muted">No digests yet.</p>
        ) : (
          <div className="divide-y divide-rule">
            {digests.map((d) => (
              <a
                key={d.id}
                href={`#/digest/${d.id}`}
                className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-[#f7f5ef]"
              >
                <div className="min-w-0">
                  <p className="font-serif text-[17px] font-medium text-ink">{d.title}</p>
                  <p className="mt-0.5 line-clamp-1 text-[12.5px] text-muted">{d.summary}</p>
                  <p className="mt-1 text-[12px] text-muted">
                    {formatDateTime(d.createdAt)} · {formatNumber(d.meta.postsInDigest)} posts · {formatUsd(d.meta.costUsd)}
                  </p>
                </div>
                <BookOpen className="h-4 w-4 shrink-0 text-muted" />
              </a>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function RunStatus({ status }: { status: RunSummary['status'] }) {
  if (status === 'running') {
    return (
      <Pill tone="accent">
        <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent" /> running
      </Pill>
    );
  }
  if (status === 'done') return <Pill tone="ok">done</Pill>;
  if (status === 'cancelled') return <Pill tone="warn">cancelled</Pill>;
  return <Pill tone="bad">failed</Pill>;
}
