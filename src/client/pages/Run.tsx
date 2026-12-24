import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Ban, BookOpen, Filter, GitBranch, ListTree, ScrollText } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../App';
import {
  Button,
  Callout,
  Card,
  CardHeader,
  Pill,
  Select,
  Spinner,
  cx,
  formatDateTime,
  formatDuration,
  formatNumber,
  formatUsd,
} from '../ui';
import { reasonWords } from '../../shared/reasons';
import { isWithoutAnswer } from '../../shared/verdicts';
import type { ChannelRecord, PostRecord, RunEvent, RunPhase, RunSummary } from '../../shared/types';
import { RunStatus } from './Project';
import { PostRow } from '../posts/PostRow';

const PHASES: { id: RunPhase; label: string }[] = [
  { id: 'resolve_seeds', label: 'Seeds' },
  { id: 'crawl', label: 'Walk' },
  { id: 'jev', label: 'Jev' },
  { id: 'llm_filter', label: 'Filter' },
  { id: 'write', label: 'Write' },
  { id: 'proofread', label: 'Proofread' },
  { id: 'render', label: 'Render' },
];

const PHASE_ORDER: Record<string, number> = {
  queued: -1,
  resolve_seeds: 0,
  crawl: 1,
  jev: 2,
  llm_filter: 3,
  write: 4,
  proofread: 5,
  render: 6,
  done: 7,
  failed: 7,
  cancelled: 7,
};

export function RunPage({ id }: { id: string }) {
  const { status } = useApp();
  const [run, setRun] = useState<RunSummary | null>(null);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [tab, setTab] = useState<'channels' | 'posts' | 'log'>('channels');
  const [posts, setPosts] = useState<PostRecord[] | null>(null);
  const [stage, setStage] = useState<'all' | 'prefilter' | 'jev' | 'llm'>('jev');
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  const fetchRun = useCallback(async () => {
    try {
      const res = await api.run(id);
      setRun(res.run);
      setChannels(res.channels);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void fetchRun();
  }, [fetchRun]);

  // live events
  useEffect(() => {
    const es = new EventSource(`/api/runs/${id}/events`);
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data) as RunEvent;
        setEvents((prev) => (prev.some((x) => x.id === ev.id) ? prev : [...prev.slice(-1999), ev]));
        if (ev.type === 'done' || ev.type === 'error') void fetchRun();
      } catch {
        /* ignore malformed frame */
      }
    };
    return () => es.close();
  }, [id, fetchRun]);

  // poll while running
  useEffect(() => {
    if (!run || run.status !== 'running') return;
    const timer = setInterval(() => void fetchRun(), 2000);
    return () => clearInterval(timer);
  }, [run, fetchRun]);

  // posts tab
  useEffect(() => {
    if (tab !== 'posts') return;
    let cancelled = false;
    setPosts(null);
    api
      .posts(id, stage)
      .then((r) => {
        if (!cancelled) setPosts(r.posts);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [id, tab, stage, run?.status]);

  useEffect(() => {
    if (tab === 'log' && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [events, tab]);

  const cancel = async () => {
    setCancelling(true);
    try {
      await api.cancelRun(id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCancelling(false);
    }
  };

  const byDepth = useMemo(() => {
    const map = new Map<number, ChannelRecord[]>();
    for (const c of channels) {
      const list = map.get(c.depth) ?? [];
      list.push(c);
      map.set(c.depth, list);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [channels]);

  if (error && !run) return <Callout tone="bad">{error}</Callout>;
  if (!run) return <Spinner />;

  const f = run.stats.funnel;
  const currentIndex = PHASE_ORDER[run.phase] ?? -1;
  const maxPosts = Math.max(1, f.postsFetched);
  const proofreadSkipped = events.some((e) => e.type === 'phase' && e.data?.phase === 'proofread' && e.data?.skipped === true);

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
            <a className="hover:text-accent" href={`#/project/${run.projectId}`}>
              {run.projectName || 'project'}
            </a>{' '}
            · run
          </p>
          <h1 className="mt-0.5 flex items-center gap-2.5 text-[22px] font-semibold tracking-tight text-ink">
            {run.status === 'running' ? 'Building digest' : run.status === 'done' ? 'Digest built' : 'Run ended'}
            <RunStatus status={run.status} />
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            started {formatDateTime(run.createdAt)}
            {run.stats.durationMs ? ` · took ${formatDuration(run.stats.durationMs)}` : ''}
            {run.stats.models.writer ? ` · writer ${run.stats.models.writer}` : ''}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {run.collectionId ? <a className="text-accent underline" href={`#/collection/${run.collectionId}`}>Its collection</a> : null}
            {run.selectionId ? <a className="text-accent underline" href={`#/selection/${run.selectionId}`}>Its selection</a> : null}
            {run.digestId ? <a className="text-accent underline" href={`#/digest/${run.digestId}`}>Its digest</a> : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {run.status === 'running' ? (
            <Button variant="danger" onClick={cancel} loading={cancelling} icon={<Ban className="h-4 w-4" />}>
              Cancel
            </Button>
          ) : null}
          {run.digestId ? (
            <Button variant="primary" onClick={() => (window.location.hash = `#/digest/${run.digestId}`)} icon={<BookOpen className="h-4 w-4" />}>
              Open digest
            </Button>
          ) : null}
        </div>
      </header>

      {error ? <Callout tone="bad">{error}</Callout> : null}
      {run.error ? <Callout tone="bad">{run.error}</Callout> : null}

      {/* phases */}
      <Card>
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          {PHASES.map((p, i) => {
            const state = i < currentIndex ? 'done' : i === currentIndex && run.status === 'running' ? 'active' : i <= currentIndex ? 'done' : 'todo';
            return (
              <React.Fragment key={p.id}>
                <span
                  className={cx(
                    'flex items-center gap-2 rounded-full px-3 py-1 text-[12.5px]',
                    state === 'active' && 'bg-accent-soft font-medium text-accent',
                    state === 'done' && 'bg-ok-soft text-ok',
                    state === 'todo' && 'bg-[#f3f0e9] text-muted',
                  )}
                >
                  {state === 'active' ? <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent" /> : null}
                  {p.label}
                  {p.id === 'proofread' && proofreadSkipped ? ' (skipped)' : ''}
                </span>
                {i < PHASES.length - 1 ? <ArrowRight className="h-3.5 w-3.5 text-rule" /> : null}
              </React.Fragment>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Funnel" subtitle="Every stage removes noise before the next one pays for it." />
          <div className="space-y-3 p-5">
            <FunnelRow label="Posts read" value={f.postsFetched} max={maxPosts} tone="neutral" />
            <FunnelRow label="After deterministic prefilter" value={f.postsAfterPrefilter} max={maxPosts} tone="neutral" />
            <FunnelRow label="After Jev classifier" value={f.postsAfterJev} max={maxPosts} tone="accent" />
            <FunnelRow
              label={run.stats.llmFilterUsed ? 'After filter model' : 'Filter model skipped (small corpus)'}
              value={f.postsAfterLlm}
              max={maxPosts}
              tone="accent"
            />
            <FunnelRow label="Handed to the writer" value={f.postsInDigest} max={maxPosts} tone="ok" />
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Channels" />
            <div className="grid grid-cols-2 gap-4 p-5">
              <MiniStat label="discovered" value={f.channelsDiscovered} />
              <MiniStat label="read" value={f.channelsFetched} />
              <MiniStat label="expanded" value={f.channelsExpanded} />
              <MiniStat label="gated out" value={f.channelsGatedOut} />
              <MiniStat label="depth reached" value={run.stats.depthReached} />
              <MiniStat label="join cap" value={status?.config.telegram.maxJoinsPerRun ?? '—'} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Cost" />
            <div className="grid grid-cols-2 gap-4 p-5">
              <MiniStat label="total" value={formatUsd(run.stats.cost.totalUsd)} />
              <MiniStat label="jev calls" value={run.stats.cost.jevCalls} />
              <MiniStat label="jev tokens" value={formatNumber(run.stats.cost.jevInputTokens)} />
              <MiniStat label="chat calls" value={run.stats.cost.chatCalls} />
              <MiniStat label="chat tokens in" value={formatNumber(run.stats.cost.chatInputTokens)} />
              <MiniStat label="chat tokens out" value={formatNumber(run.stats.cost.chatOutputTokens)} />
            </div>
          </Card>
        </div>
      </div>

      {/* tabs */}
      <div className="flex items-center gap-1 border-b border-rule">
        <TabButton active={tab === 'channels'} onClick={() => setTab('channels')} icon={<GitBranch className="h-3.5 w-3.5" />}>
          Channels ({channels.length})
        </TabButton>
        <TabButton active={tab === 'posts'} onClick={() => setTab('posts')} icon={<ListTree className="h-3.5 w-3.5" />}>
          Posts
        </TabButton>
        <TabButton active={tab === 'log'} onClick={() => setTab('log')} icon={<ScrollText className="h-3.5 w-3.5" />}>
          Log ({events.length})
        </TabButton>
      </div>

      {tab === 'channels' ? (
        <div className="space-y-4">
          {byDepth.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted">No channels yet.</p>
          ) : (
            byDepth.map(([depth, list]) => (
              <Card key={depth}>
                <CardHeader title={`Depth ${depth}`} subtitle={`${list.length} channel(s)`} />
                <div className="divide-y divide-rule">
                  {list.map((c) => (
                    <div key={c.tgId} className="flex items-start justify-between gap-4 px-5 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-medium text-ink">{c.title}</span>
                          {c.username ? (
                            <a
                              className="font-mono text-[12px] text-muted hover:text-accent"
                              href={`https://t.me/${c.username}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              @{c.username}
                            </a>
                          ) : null}
                          <ChannelStatus status={c.status} />
                          {c.participants ? <span className="text-[12px] text-muted">{formatNumber(c.participants)} subs</span> : null}
                        </div>
                        {c.reason ? <p className="mt-1 text-[12.5px] text-muted">{c.reason}</p> : null}
                        <p className="mt-1 text-[12.5px] text-muted tabular-nums">
                          {c.stats.postsFetched} read → {c.stats.postsAfterPrefilter} prefilter → {c.stats.postsAfterJev} jev
                          {c.stats.postsAfterJev > 0
                            ? ` · relevance ${c.stats.meanRelevance.toFixed(2)} · signal ${c.stats.meanSignal.toFixed(2)}`
                            : ''}
                        </p>
                      </div>
                      <div className="w-28 shrink-0">
                        <div className="mb-1 flex justify-between text-[11.5px] text-muted">
                          <span>score</span>
                          <span className="tabular-nums">{c.score === null ? '—' : c.score.toFixed(2)}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-[#f3f0e9]">
                          <div
                            className={cx('h-full rounded-full', (c.score ?? 0) >= 0.35 ? 'bg-ok' : 'bg-[#cfcabd]')}
                            style={{ width: `${Math.min(100, (c.score ?? 0) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ))
          )}
        </div>
      ) : null}

      {tab === 'posts' ? (
        <Card>
          <CardHeader
            title="Posts"
            subtitle="Inspect what each stage decided."
            action={
              <div className="flex items-center gap-2">
                <Filter className="h-3.5 w-3.5 text-muted" />
                <Select value={stage} onChange={(e) => setStage(e.target.value as typeof stage)} className="w-56">
                  <option value="all">all posts</option>
                  <option value="prefilter">survived the prefilter</option>
                  <option value="jev">kept by Jev</option>
                  <option value="llm">kept by the filter model</option>
                </Select>
              </div>
            }
          />
          {posts === null ? (
            <div className="p-8">
              <Spinner />
            </div>
          ) : posts.length === 0 ? (
            <p className="px-5 py-8 text-center text-[13px] text-muted">No posts at this stage.</p>
          ) : (
            <div className="divide-y divide-rule">
              {posts.slice(0, 200).map((p) => (
                <PostRow
                  key={`${p.channelTgId}:${p.msgId}`}
                  post={{ ...p, channelTitle: p.channelTitle ?? p.channelTgId }}
                  pills={
                    <>
                      {p.prefilter === 'drop' ? <Pill tone="bad" wrap>prefilter: {reasonWords(p.prefilterReason ?? '')}</Pill> : null}
                      {p.jev ? (
                        <Pill tone={p.jev.keep ? 'ok' : isWithoutAnswer(p.jev.reason) ? 'warn' : 'neutral'} wrap>
                          {isWithoutAnswer(p.jev.reason)
                            ? `no answer from Jev: ${reasonWords(p.jev.reason!)}`
                            : `jev ${p.jev.relevance.toFixed(2)}/${p.jev.signal.toFixed(2)}${p.jev.kind ? ` · ${p.jev.kind}` : ''}${p.jev.reason ? ` · ${reasonWords(p.jev.reason)}` : ''}`}
                        </Pill>
                      ) : null}
                      {p.llm ? (
                        <Pill tone={p.llm.keep ? 'accent' : 'neutral'} wrap>
                          llm {p.llm.keep ? 'keep' : 'drop'} · {p.llm.importance}/5
                          {p.llm.topic ? ` · ${p.llm.topic}` : ''}
                        </Pill>
                      ) : null}
                    </>
                  }
                >
                  {p.llm?.gist ? (
                    <p className="mt-1.5 text-[13px] text-accent" dir="auto">
                      gist: {p.llm.gist}
                    </p>
                  ) : null}
                </PostRow>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'log' ? (
        <Card>
          <div ref={logRef} className="thin-scroll max-h-[520px] overflow-y-auto p-4 font-mono text-[12px] leading-relaxed">
            {events.length === 0 ? (
              <p className="text-muted">No events yet.</p>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="flex gap-3 py-0.5">
                  <span className="shrink-0 text-muted">{new Date(ev.ts).toLocaleTimeString()}</span>
                  <span
                    className={cx(
                      'shrink-0 uppercase',
                      ev.level === 'error' && 'text-bad',
                      ev.level === 'warn' && 'text-warn',
                      ev.level === 'success' && 'text-ok',
                      ev.level === 'info' && 'text-muted',
                    )}
                  >
                    {ev.type}
                  </span>
                  <span className="text-ink/90">{ev.message}</span>
                </div>
              ))
            )}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'flex cursor-pointer items-center gap-2 border-b-2 px-3 py-2 text-[13px] transition',
        active ? 'border-accent font-medium text-accent' : 'border-transparent text-muted hover:text-ink',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function FunnelRow({ label, value, max, tone }: { label: string; value: number; max: number; tone: 'neutral' | 'accent' | 'ok' }) {
  const pct = Math.min(100, (value / max) * 100);
  const bar = tone === 'ok' ? 'bg-ok' : tone === 'accent' ? 'bg-accent' : 'bg-[#bfb9aa]';
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-4 text-[13px]">
        <span className="text-ink/90">{label}</span>
        <span className="font-medium text-ink tabular-nums">{formatNumber(value)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#f3f0e9]">
        <div className={cx('h-full rounded-full transition-all duration-500', bar)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] tracking-wide text-muted uppercase">{label}</p>
      <p className="text-[17px] font-semibold text-ink tabular-nums">{value}</p>
    </div>
  );
}

export function ChannelStatus({ status }: { status: ChannelRecord['status'] }) {
  const map: Record<ChannelRecord['status'], { tone: 'neutral' | 'ok' | 'warn' | 'bad' | 'accent'; label: string }> = {
    queued: { tone: 'neutral', label: 'queued' },
    joined: { tone: 'neutral', label: 'joined' },
    fetched: { tone: 'neutral', label: 'read' },
    expanded: { tone: 'ok', label: 'expanded' },
    gated_out: { tone: 'warn', label: 'gated out' },
    failed: { tone: 'bad', label: 'failed' },
    skipped: { tone: 'neutral', label: 'skipped' },
  };
  const item = map[status] ?? { tone: 'neutral' as const, label: status };
  return <Pill tone={item.tone}>{item.label}</Pill>;
}
