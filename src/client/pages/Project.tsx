import { ProjectScopeCard } from '../settings/ProjectScope';
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { api, loadFailure } from '../api';
import type { Project, ProjectBrief } from '../../shared/types';
import { useApp } from '../appState';
import { useClaudeName } from '../claudeModels';
import { navigate } from '../navigation/route';
import { DeleteButton } from '../deletion/DeleteButton';
import { RunNow } from '../RunNow';
import { ProjectWalkTopic } from '../walkTopic/ProjectWalkTopic';
import { WalkTopicCostNote } from '../walkTopic/WalkTopicCostNote';
import { useWalkTopicCost } from '../walkTopic/useWalkTopicCost';
import type { WalkTopic } from '../../shared/walkTopic';
import { BriefEditor } from '../BriefEditor';
import {
  Callout,
  Card,
  CardHeader,
  Field,
  Input,
  Select,
  Spinner,
} from '../ui';
import { DigestLanguageField } from '../SettingsStepFields';
import { EFFORT_OPTIONS, SETTINGS_INFO, windowOptionsFor, writerEffortHint } from '../settingsCopy';
import type { ReasoningEffort, RunSummary } from '../../shared/types';
import type { ProjectCollections } from '../../shared/collections';
import type { ListedPrompt } from '../../shared/prompts';
import { ProjectBody } from '../project/ProjectBody';
import { ProjectSeeds } from '../seeds/ProjectSeeds';
import { earlierSeeds } from '../../shared/seeds';
import { Questions } from '../questions/QuestionList';
import { DigestInstructions } from '../project/DigestInstructions';
import { NUMBER_SETTINGS, rangeSentence, settingOfSentence, type NumberSetting } from '../../shared/projectLimits';
import type { DigestLength, DigestPromptView } from '../../shared/digestLength';

export function ProjectPage({ id }: { id: string }) {
  const { status } = useApp();
  const claudeWriter = useClaudeName()('writer');
  const [project, setProject] = useState<Project | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [collections, setCollections] = useState<ProjectCollections | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingBrief, setSavingBrief] = useState(false);
  const [editingBrief, setEditingBrief] = useState(false);
  const [prompts, setPrompts] = useState<ListedPrompt[] | null>(null);
  const [digest, setDigest] = useState<DigestPromptView | null>(null);
  /** The sentence about the number that was refused last. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** How often each number wasn't saved: a part of its field's key, because a field made anew shows the stored value. */
  const [resets, setResets] = useState<Partial<Record<NumberSetting, number>>>({});

  const walkCost = useWalkTopicCost(id, `${project?.updatedAt}/${runs.length}/${runs[0]?.status}`);

  const load = useCallback(async () => {
    try {
      const [res, held] = await Promise.all([api.project(id), api.projectCollections(id)]);
      setProject(res.project);
      setRuns(res.runs);
      setCollections(held);
      setError(null);
    } catch (err) {
      setError(loadFailure(err));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    api.prompts().then(
      (r) => setPrompts(r.prompts),
      () => {
        /* the run then goes by the project's last choice */
      },
    );
  }, []);

  // Loaded again when the project changes: its length, its instructions and its language.
  useEffect(() => {
    api.digestPrompt('projects', id).then(setDigest, () => undefined);
  }, [id, project?.updatedAt]);

  const start = async (lookbackHours: number, thenRun?: string, digestLength?: DigestLength) => {
    setStarting(true);
    setError(null);
    try {
      const res = await api.startRun(id, lookbackHours, thenRun, digestLength);
      navigate(`run/${res.runId}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  /** Why it couldn't be saved; null when it was. */
  const patchSettings = async (patch: Partial<Project['settings']>): Promise<string | null> => {
    if (!project) return null;
    setSaving(true);
    let stored: Project | undefined;
    try {
      // The settings are replaced whole, and another tab may have saved instructions since this one loaded.
      ({ project: stored } = await api.project(project.id));
      const res = await api.updateProject(project.id, { settings: { ...stored.settings, ...patch } });
      setProject(res.project);
      setError(null);
      setRefusal(null);
      return null;
    } catch (err) {
      const why = (err as Error).message;
      const setting = settingOfSentence(why);
      if (stored) setProject(stored);
      setRefusal(setting ? why : null);
      setError(setting ? null : why);
      return why;
    } finally {
      setSaving(false);
    }
  };

  const saveNumber = async (setting: NumberSetting, typed: string) => {
    if (typed === String(project?.settings[setting])) return;
    if (typed === '') {
      // An emptied field is no number: `Number('')` would send a 0.
      setRefusal(rangeSentence(setting));
      setError(null);
    } else if ((await patchSettings({ [setting]: Number(typed) })) === null) return;
    setResets((all) => ({ ...all, [setting]: (all[setting] ?? 0) + 1 }));
  };

  const numberField = (setting: NumberSetting) => {
    const { label, min, max } = NUMBER_SETTINGS[setting];
    return (
      <Field
        label={label}
        info={SETTINGS_INFO[setting]}
        hint={
          refusal && settingOfSentence(refusal) === setting ? (
            <span role="alert" className="text-bad">
              {refusal} Nothing was changed.
            </span>
          ) : null
        }
      >
        <Input
          key={`${project?.settings[setting]}/${resets[setting] ?? 0}`}
          type="number"
          min={min}
          max={max}
          defaultValue={project?.settings[setting]}
          onBlur={(e) => void saveNumber(setting, e.target.value)}
        />
      </Field>
    );
  };

  /** Why they couldn't be saved; null when they were. */
  const saveSeeds = async (seeds: Project['seeds']): Promise<string | null> => {
    try {
      const res = await api.updateProject(id, { seeds });
      setProject(res.project);
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };

  const saveBrief = async (brief: ProjectBrief) => {
    if (!project) return;
    setSavingBrief(true);
    try {
      const res = await api.updateProject(project.id, { brief });
      setProject(res.project);
      setEditingBrief(false);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingBrief(false);
    }
  };

  const saveWalkTopic = async (walkTopic: WalkTopic | null) => {
    if (!project) return;
    setSaving(true);
    try {
      const res = await api.updateProject(project.id, { walkTopic });
      setProject(res.project);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (error && !project) return <Callout tone="bad">{error}</Callout>;
  if (!project) return <Spinner />;

  // Only a walk keeps another one from being started; jobs run beside it.
  const running = runs.find((r) => r.status === 'running' && r.kind === 'walk');

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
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
        <div className="flex shrink-0 flex-wrap items-start gap-2">
          <DeleteButton kind="project" id={project.id} label="Delete" onDeleted={() => navigate('projects')} />
          <RunNow
            lookbackHours={project.settings.lookbackHours}
            thenRun={project.settings.thenRun}
            prompts={prompts}
            runs={runs}
            digest={digest}
            onStart={(hours, thenRun, digestLength) => void start(hours, thenRun, digestLength)}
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
      {walkCost.cost ? <WalkTopicCostNote cost={walkCost.cost} /> : null}

      <Questions of="projects" id={id} />

      <ProjectBody
        brief={project.brief}
        data={collections}
        runs={runs}
        editing={editingBrief}
        briefEditor={
          <BriefEditor brief={project.brief} language={project.settings.language} saving={savingBrief} onSave={(b) => void saveBrief(b)} onCancel={() => setEditingBrief(false)} />
        }
        onEdit={() => setEditingBrief(true)}
        onRefresh={() => void load()}
        onMerge={() => navigate(`project/${id}/merge`)}
        walkTopic={
          <ProjectWalkTopic
            key={JSON.stringify(project.walkTopic ?? null)}
            saved={project.walkTopic}
            same={Boolean(project.walkTopic) && walkCost.loaded && !walkCost.cost}
            jevOff={status?.config.jev.enabled === false}
            saving={saving}
            onSave={(topic) => void saveWalkTopic(topic)}
          />
        }
        hasWalkTopic={Boolean(project.walkTopic)}
        seeds={
          <ProjectSeeds
            saved={project.seeds}
            earlier={earlierSeeds(collections?.collections.map((c) => c.seeds) ?? [])}
            ready={status?.ready ?? true}
            hasWalkTopic={Boolean(project.walkTopic)}
            description={project.brief.description}
            topic={project.walkTopic ?? { topicStatement: project.brief.topicStatement, coverage: project.brief.coverage ?? [] }}
            keywords={project.brief.keywords}
            lookbackHours={project.settings.lookbackHours}
            save={saveSeeds}
          />
        }
        settings={
        <>
        <Card className={digest ? 'lg:row-span-2' : undefined}>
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
                {windowOptionsFor(project.settings.lookbackHours).map((o) => (
                  <option key={o.hours} value={o.hours}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            {numberField('postsPerChannel')}
            {numberField('maxChannelsTotal')}
            {numberField('maxSimilarPerChannel')}
            <DigestLanguageField language={project.settings.language} brief={project.brief} onChange={(language) => void patchSettings({ language })} />
            <Field
              label="Model effort"
              info={SETTINGS_INFO.reasoningEffort}
              hint={
                <>
                  {project.settings.reasoningEffort
                    ? null
                    : `Not set for this project — the global default (${status?.config.llm.reasoningEffort ?? 'low'}) applies. `}
                  {writerEffortHint(claudeWriter)}
                </>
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
        {digest ? (
          // Keyed by the stored text, so that saving another setting keeps what is being typed.
          <DigestInstructions key={JSON.stringify(digest.own)} view={digest} saving={saving} onSave={(digestInstructions) => void patchSettings({ digestInstructions })} />
        ) : null}
        <ProjectScopeCard
          key={JSON.stringify(project.settings.scopeCheck ?? {})}
          own={project.settings.scopeCheck ?? {}}
          app={{ readerModel: status?.config.scopeCheck.readerModel ?? '' }}
          saving={saving}
          onSave={(scopeCheck) => patchSettings({ scopeCheck })}
        />
        </>
        }
      />
    </div>
  );
}
