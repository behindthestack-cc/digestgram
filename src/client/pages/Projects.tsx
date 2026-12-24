import React, { useEffect, useState } from 'react';
import { FolderKanban, Plus, Trash2, ArrowRight, AlertTriangle } from 'lucide-react';
import { api } from '../api';
import type { ProjectSummary } from '../../shared/types';
import { navigate, useApp } from '../App';
import { deleteProject } from '../deletion/deleteProject';
import { Button, Callout, Card, EmptyState, Pill, Spinner, formatRelative } from '../ui';

export function ProjectsPage() {
  const { status } = useApp();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Why a project that was to be deleted is still there. */
  const [kept, setKept] = useState<{ id: string; notice: React.ReactNode } | null>(null);

  useEffect(() => {
    api
      .projects()
      .then((r) => setProjects(r.projects))
      .catch((err) => setError((err as Error).message));
  }, []);

  const remove = async (project: ProjectSummary) => {
    const gone = () => setProjects((prev) => (prev ?? []).filter((p) => p.id !== project.id));
    await deleteProject(project, gone, (notice) => setKept({ id: project.id, notice }));
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">Projects</h1>
          <p className="mt-1 text-[13.5px] text-muted">
            A project is one social bubble: a description, a set of seed channels and a walk depth. Every run writes a
            digest you can reopen later.
          </p>
        </div>
        <Button variant="primary" onClick={() => navigate('new')} icon={<Plus className="h-4 w-4" />}>
          New project
        </Button>
      </header>

      {status && !status.ready ? (
        <Callout tone="warn" title="Finish setup first">
          Telegram and/or OpenRouter are not connected yet.{' '}
          <a className="text-accent underline" href="#/setup">
            Open the setup wizard
          </a>
          .
        </Callout>
      ) : null}

      {error ? <Callout tone="bad">{error}</Callout> : null}

      {projects === null ? (
        <Spinner />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-8 w-8" />}
          title="No projects yet"
          description="Describe a bubble, pick a few seed channels and choose how deep to walk. The app does the rest."
          action={
            <Button variant="primary" onClick={() => navigate('new')} icon={<Plus className="h-4 w-4" />}>
              Create the first project
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3">
          {projects.map((p) => (
            <Card key={p.id} className="transition-colors hover:border-[#cfcabd]">
              <div className="flex items-start justify-between gap-4 p-5">
                <div className="min-w-0">
                  <a href={`#/project/${p.id}`} className="text-[15.5px] font-semibold text-ink hover:text-accent">
                    {p.name}
                  </a>
                  <p className="mt-1 line-clamp-2 text-[13.5px] text-muted">
                    {p.brief.topicStatement || p.brief.description || 'No description'}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Pill>{p.seeds.length} seeds</Pill>
                    <Pill>depth {p.settings.depth}</Pill>
                    <Pill>{p.settings.lookbackHours}h window</Pill>
                    <Pill tone={p.digestCount ? 'ok' : 'neutral'}>{p.digestCount ?? 0} digests</Pill>
                    <span className="text-[12px] text-muted">created {formatRelative(p.createdAt)}</span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {p.seeds.slice(0, 6).map((s) => (
                      <span
                        key={s.tgId}
                        className="rounded border border-rule bg-[#f7f5ef] px-2 py-0.5 text-[12px] text-muted"
                      >
                        {s.username ? `@${s.username}` : s.title}
                      </span>
                    ))}
                    {p.seeds.length > 6 ? <span className="text-[12px] text-muted">+{p.seeds.length - 6}</span> : null}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button size="sm" variant="ghost" onClick={() => remove(p)} icon={<Trash2 className="h-3.5 w-3.5" />}>
                    Delete
                  </Button>
                  <Button size="sm" onClick={() => navigate(`project/${p.id}`)} icon={<ArrowRight className="h-3.5 w-3.5" />}>
                    Open
                  </Button>
                </div>
              </div>
              {kept?.id === p.id && kept.notice ? <div className="px-5 pb-5">{kept.notice}</div> : null}
            </Card>
          ))}
        </div>
      )}

      {projects && projects.length > 0 && status && !status.ready ? (
        <p className="flex items-center gap-2 text-[12.5px] text-muted">
          <AlertTriangle className="h-3.5 w-3.5" /> Runs need both connections.
        </p>
      ) : null}
    </div>
  );
}
