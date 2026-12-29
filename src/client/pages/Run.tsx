import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, BookOpen, GitBranch, ListTree, ScrollText } from 'lucide-react';
import { api, loadFailure } from '../api';
import { useApp } from '../appState';
import { WalkCountsNote } from '../WalkCountsNote';
import {
  Button,
  Callout,
  Card,
  CardHeader,
  Spinner,
  cx,
  formatDateTime,
  formatDuration,
  formatNumber,
} from '../ui';
import type { ChannelRecord, PostRecord, RunEvent, RunSummary } from '../../shared/types';
import { RunStatus } from '../runs/RunStatus';
import { ChannelStatus } from '../collections/ChannelStatus';
import { RunLog } from '../runs/RunLog';
import { PhaseStrip } from '../runs/PhaseStrip';
import { RunPosts } from '../runs/RunPosts';
import { digestRows } from '../runs/digestRows';
import { UnreadNote } from '../runs/UnreadNote';
import { AfterRun, useMadeSelection } from '../runs/AfterRun';
import { RunResults } from '../runs/RunResults';
import { ContinueDigest, useContinuation } from '../runs/ContinueDigest';
import { AfterSelection } from '../runs/AfterSelection';
import { WRITING_PHASES } from '../../shared/runPhases';
import { useFollow } from '../runs/useFollow';
import { listen, withEvent, type Listening } from '../runs/runEvents';
import { NotLoaded } from '../runs/NotLoaded';
import { MergeRun } from '../merge/MergeRun';
import { CombineRun } from '../combine/CombineRun';
import { SelectionRunPage } from '../runs/SelectionRun';
import { DigestRun } from '../runs/DigestRun';
import { QuestionRun } from '../runs/QuestionRun';
import { CommentsRun } from '../runs/CommentsRun';
import { TrialRun } from '../runs/TrialRun';
import { ScopeCheckRun } from '../scopeCheck/ScopeCheckRun';
import { countWords } from '../../shared/words';
import { walkCount, type WalkState } from '../../shared/walkCounts';
import { WalkTopicFunnelNote, funnelRows } from '../walkTopic/runWords';
import { modelName, priceWords } from '../../shared/subscription';

/**
 * The page of one run. Its state is all about that run, so another one starts it anew. The key is here
 * and not in App.tsx, where the other pages have theirs, because no test renders `App`.
 */
export function RunPage({ id }: { id: string }) {
  return <PageOfRun key={id} id={id} />;
}

function PageOfRun({ id }: { id: string }) {
  const { status } = useApp();
  const [run, setRun] = useState<RunSummary | null>(null);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [tab, setTab] = useState<'channels' | 'posts' | 'log'>('channels');
  const [posts, setPosts] = useState<PostRecord[] | null>(null);
  const [stage, setStage] = useState<'all' | 'prefilter' | 'jev' | 'llm'>('jev');
  const [error, setError] = useState<string | null>(null);
  /** Why the run isn't there yet. */
  const [failure, setFailure] = useState<Error | null>(null);
  const stream = useRef<Listening>(undefined);
  const [cancelling, setCancelling] = useState(false);
  // Apart from `error`, which the next answer about the run clears.
  const [cancelError, setCancelError] = useState<string | null>(null);

  const { ask } = useFollow(
    () => ({
      read: () => api.run(id),
      show: (r) => {
        setRun(r.run);
        setChannels(r.channels);
        setError(null);
        // The log goes on, also that of a run that has ended.
        const notListening = stream.current?.answered() ?? false;
        return notListening || r.run.status === 'running';
      },
      fail: (err) => {
        setFailure(err);
        setError(loadFailure(err));
      },
      every: 2000,
      sinceAnswer: true,
    }),
    [id],
  );

  // Its events, also of a run that has ended; their end asks how it stands.
  useEffect(() => (stream.current = listen(id, (ev) => setEvents((prev) => withEvent(prev, ev)), () => void ask())), [id]);

  const made = useMadeSelection(run && run.kind === 'walk' ? run.selectionId : null, run?.status === 'running');
  const continuation = useContinuation(run?.kind === 'walk' ? run : null);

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

  const cancel = async () => {
    setCancelling(true);
    setCancelError(null);
    try {
      await api.cancelRun(id);
    } catch (err) {
      setCancelError((err as Error).message);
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

  if (!run) return failure ? <NotLoaded failure={failure} /> : <Spinner />;
  const problems = (
    <>
      {error ? <Callout tone="bad">{error}</Callout> : null}
      {cancelError && run.status === 'running' ? <Callout tone="bad">{cancelError}</Callout> : null}
    </>
  );
  if (run.kind === 'selection') {
    return (
      <>
        {problems}
        <SelectionRunPage run={run} events={events} cancelling={cancelling} onCancel={() => void cancel()} />
      </>
    );
  }

  if (run.kind === 'merge') {
    return (
      <>
        {problems}
        <MergeRun run={run} events={events} cancelling={cancelling} onCancel={() => void cancel()} />
      </>
    );
  }

  if (run.kind === 'combine') {
    return (
      <>
        {problems}
        <CombineRun run={run} events={events} cancelling={cancelling} onCancel={() => void cancel()} />
      </>
    );
  }

  if (run.kind === 'comments') {
    return (
      <>
        {problems}
        <CommentsRun run={run} events={events} cancelling={cancelling} onCancel={() => void cancel()} />
      </>
    );
  }

  if (run.kind === 'scope_check') {
    return (
      <>
        {problems}
        <ScopeCheckRun run={run} events={events} cancelling={cancelling} onCancel={() => void cancel()} />
      </>
    );
  }

  if (run.kind === 'trial') {
    return (
      <>
        {problems}
        <TrialRun run={run} events={events} cancelling={cancelling} onCancel={() => void cancel()} />
      </>
    );
  }

  if (run.kind === 'question') {
    return (
      <>
        {problems}
        <QuestionRun run={run} events={events} cancelling={cancelling} onCancel={() => void cancel()} />
      </>
    );
  }

  if (run.kind === 'digest') {
    return (
      <>
        {problems}
        <DigestRun run={run} events={events} cancelling={cancelling} onCancel={() => void cancel()} />
      </>
    );
  }

  const f = run.stats.funnel;
  const walk: WalkState = run.status === 'running' ? 'going' : run.status === 'done' ? 'done' : 'ended';
  const collectionDeleted = Boolean(run.deleted?.includes('collection'));
  const selectionDeleted = Boolean(run.deleted?.includes('selection'));
  const maxPosts = Math.max(1, f.postsFetched);
  /** A run with a choice “then run” writes no digest of its own. */
  const digest = !run.stats.thenRun;
  const title = digest
    ? { running: 'Building digest', done: 'Digest built' }
    : { running: 'Making a selection', done: 'Selection made' };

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
            {run.status === 'running' ? title.running : run.status === 'done' ? title.done : 'Run ended'}
            <RunStatus status={run.status} />
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            started {formatDateTime(run.createdAt)}
            {run.stats.durationMs ? ` · took ${formatDuration(run.stats.durationMs)}` : ''}
            {digest && run.stats.models.writer ? ` · writer ${modelName(run.stats.models.writer)}` : ''}
          </p>
          <RunResults run={run} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {run.status !== 'running' ? null : WRITING_PHASES.includes(run.phase) ? (
            <p className="text-[13px] text-ink">It is too late to cancel.</p>
          ) : (
            <Button variant="danger" onClick={cancel} loading={cancelling} icon={<Ban className="h-4 w-4" />}>
              Cancel
            </Button>
          )}
          {run.digestId && !run.deleted?.includes('digest') ? (
            <Button variant="primary" onClick={() => (window.location.hash = `#/digest/${run.digestId}`)} icon={<BookOpen className="h-4 w-4" />}>
              Open digest
            </Button>
          ) : null}
        </div>
      </header>

      {problems}
      {run.error ? <Callout tone="bad">{run.error}</Callout> : null}

      <PhaseStrip status={run.status} phase={run.phase} events={events} digest={digest} selected={made?.status === 'finished' && made.collection.status === 'finished'} />
      <UnreadNote note={run.stats.reading?.note} />
      <ContinueDigest run={run} continuation={continuation} />
      {made ? <AfterRun selection={made} /> : null}
      {made ? <AfterSelection run={run} selection={made} goesOn={continuation !== null && !(continuation instanceof Error)} /> : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Funnel" subtitle="Every stage removes noise before the next one pays for it." />
          <div className="space-y-3 p-5">
            <FunnelRow label="Posts read" value={f.postsFetched} max={maxPosts} tone="neutral" />
            <FunnelRow label="After deterministic prefilter" value={f.postsAfterPrefilter} max={maxPosts} tone="neutral" />
            {funnelRows(run.stats).map((row) => (
              <FunnelRow key={row.label} label={row.label} value={row.value} max={maxPosts} tone="accent" />
            ))}
            {(digest ? digestRows(run.stats) : []).map((row) => (
              <FunnelRow key={row.label} label={row.label} value={row.value} max={maxPosts} tone={row.writer ? 'ok' : 'accent'} />
            ))}
            <WalkTopicFunnelNote stats={run.stats} status={run.status} phase={run.phase} deleted={run.deleted} />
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
              <MiniStat label="join cap" value={status ? (status.config.telegram.joinPublicChannels ? status.config.telegram.maxJoinsPerRun : 'off') : '—'} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Cost" />
            <div className="grid grid-cols-2 gap-4 p-5">
              <MiniStat label="total" value={priceWords(run.stats.cost.totalUsd, run.stats.cost.subscriptionTokens)} />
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
          Channels{collectionDeleted ? '' : ` (${channels.length})`}
        </TabButton>
        <TabButton active={tab === 'posts'} onClick={() => setTab('posts')} icon={<ListTree className="h-3.5 w-3.5" />}>
          Posts
        </TabButton>
        <TabButton active={tab === 'log'} onClick={() => setTab('log')} icon={<ScrollText className="h-3.5 w-3.5" />}>
          Log ({events.length})
        </TabButton>
      </div>

      {tab === 'channels' && collectionDeleted ? (
        <Callout title="The channels were deleted">They went with the collection. The numbers above still say what this run read.</Callout>
      ) : tab === 'channels' ? (
        <div className="space-y-4">
          {run.stats.walkTopic ? (
            <p className="text-[12.5px] leading-relaxed text-muted">The “jev” counts and the scores of the channels go by the walk topic.</p>
          ) : run.status === 'done' ? (
            <WalkCountsNote channels={channels} surviving={f.postsAfterJev} />
          ) : null}
          {byDepth.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted">No channels yet.</p>
          ) : (
            byDepth.map(([depth, list]) => (
              <Card key={depth}>
                <CardHeader title={`Depth ${depth}`} subtitle={countWords(list.length, 'channel')} />
                <div className="divide-y divide-rule">
                  {list.map((c) => (
                    <div key={c.tgId} className="flex items-start justify-between gap-4 px-5 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="max-w-full min-w-0 text-[14px] font-medium break-words text-ink" dir="auto">{c.title}</span>
                          {c.username ? (
                            <a
                              className="font-mono text-[12px] break-all text-muted hover:text-accent"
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
                        <p className="mt-1 text-[12.5px] text-muted tabular-nums">{channelPosts(c, walk)}</p>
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

      {tab === 'posts' && selectionDeleted ? (
        <Callout title="The verdicts were deleted">
          They went with the selection. The numbers above still say what each stage kept.
          {collectionDeleted ? null : (
            <>
              {' '}
              <a className="text-accent underline" href={`#/collection/${run.collectionId}`}>
                The posts are still in the collection.
              </a>
            </>
          )}
        </Callout>
      ) : tab === 'posts' ? (
        <RunPosts
          posts={posts}
          stage={stage}
          onStage={setStage}
          selectionId={run.selectionId}
          onCriteria={Boolean(run.stats.walkTopic?.asked)}
          readers={Boolean(run.stats.reading)}
        />
      ) : null}

      {tab === 'log' ? <RunLog events={events} /> : null}
    </div>
  );
}

function channelPosts(c: ChannelRecord, walk: WalkState): string {
  const count = walkCount(c, walk);
  if (count === 'not read') return count;
  const jev = count === 'counted' ? `${c.stats.postsAfterJev} jev` : count;
  const means = c.stats.postsAfterJev > 0 ? ` · relevance ${c.stats.meanRelevance.toFixed(2)} · signal ${c.stats.meanSignal.toFixed(2)}` : '';
  return `${c.stats.postsFetched} read → ${c.stats.postsAfterPrefilter} prefilter → ${jev}${means}`;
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
