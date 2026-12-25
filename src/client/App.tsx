import React, { Suspense, createContext, lazy, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ScopeCheckPage } from './scopeCheck/ScopeCheckPage';
import {
  BookOpen,
  Bookmark,
  CheckCircle2,
  FolderKanban,
  Layers,
  Plus,
  Settings,
  SlidersHorizontal,
  AlertTriangle,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { api } from './api';
import { AppVersion } from './AppVersion';
import { PageBoundary } from './PageBoundary';
import { breakableId, cx, Pill, Spinner } from './ui';
import type { SetupStatus } from '../shared/types';
import { ProjectsPage } from './pages/Projects';
import { ProjectPage } from './pages/Project';
import { RunPage } from './pages/Run';
import { CollectionPage } from './pages/Collection';
import { MergePage } from './merge/MergePage';
import { CombinePage } from './combine/CombinePage';
import { COMBINE_OPERATIONS, type CombineOperation } from '../shared/combine';
import { FirstSelectionPage } from './merge/FirstSelection';
import { SelectionPage } from './pages/Selection';
import { LibraryPage } from './pages/Library';

// The pages that few visits need are loaded when they are first opened, so that the first one stays small.
const RefreshPlanPage = lazy(() => import('./refresh/RefreshPlanPage').then((m) => ({ default: m.RefreshPlanPage })));
const ChangesPage = lazy(() => import('./changes/ChangesPage').then((m) => ({ default: m.ChangesPage })));
const RefreshPage = lazy(() => import('./refresh/RefreshPage').then((m) => ({ default: m.RefreshPage })));
const SetupPage = lazy(() => import('./pages/Setup').then((m) => ({ default: m.SetupPage })));
const NewProjectPage = lazy(() => import('./pages/NewProject').then((m) => ({ default: m.NewProjectPage })));
const NewSelectionPage = lazy(() => import('./pages/NewSelection').then((m) => ({ default: m.NewSelectionPage })));
const AskQuestionPage = lazy(() => import('./pages/AskQuestion').then((m) => ({ default: m.AskQuestionPage })));
const AnalysisPage = lazy(() => import('./pages/Analysis').then((m) => ({ default: m.AnalysisPage })));
const CommentFetchPage = lazy(() => import('./pages/CommentFetch').then((m) => ({ default: m.CommentFetchPage })));
const CommentsPage = lazy(() => import('./pages/Comments').then((m) => ({ default: m.CommentsPage })));
const SideBySidePage = lazy(() => import('./pages/SideBySide').then((m) => ({ default: m.SideBySidePage })));
const ComparePage = lazy(() => import('./pages/Compare').then((m) => ({ default: m.ComparePage })));
const DigestPage = lazy(() => import('./pages/Digest').then((m) => ({ default: m.DigestPage })));
const PromptsPage = lazy(() => import('./pages/Prompts').then((m) => ({ default: m.PromptsPage })));
const PromptPageView = lazy(() => import('./pages/Prompt').then((m) => ({ default: m.PromptPageView })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));

// ---------------------------------------------------------------- routing

export type Route =
  | { name: 'setup' }
  | { name: 'settings' }
  | { name: 'projects' }
  | { name: 'new'; check?: string }
  | { name: 'project'; id: string }
  | { name: 'run'; id: string }
  | { name: 'digest'; id: string }
  | { name: 'collection'; id: string }
  | { name: 'refreshPlan'; id: string }
  | { name: 'refresh'; id: string }
  | { name: 'changes'; a: string; b?: string }
  | { name: 'firstSelection'; id: string }
  | { name: 'merge'; id: string }
  | { name: 'selection'; id: string }
  | { name: 'askQuestion'; id: string; from: string | null; after: string | null; question: string; made: boolean }
  | { name: 'analysis'; id: string; finding?: number }
  | { name: 'scopeCheck'; id: string }
  | { name: 'commentFetch'; id: string }
  | { name: 'comments'; id: string }
  | { name: 'sideBySide'; a: string; b: string }
  | { name: 'newSelection'; id: string; askAgain: boolean; step?: 'looser' | 'stricter'; check?: string }
  | { name: 'compare'; a: string; b: string }
  | { name: 'combine'; a: string; b?: string; group?: CombineOperation }
  | { name: 'library' }
  | { name: 'prompts' }
  | { name: 'prompt'; id: string };

export function parseHash(hash: string): Route {
  // What follows a "?" is the page's own, such as a search.
  const path = hash.replace(/^#\/?/, '').split('?')[0]!.split('/');
  const [head, id, sub, more] = path;
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  switch (head) {
    case 'setup':
      return { name: 'setup' };
    case 'settings':
      return { name: 'settings' };
    case 'new':
      return { name: 'new', check: query.get('check') ?? undefined };
    case 'project':
      if (id && sub === 'merge') return { name: 'merge', id };
      return id ? { name: 'project', id } : { name: 'projects' };
    case 'run':
      return id ? { name: 'run', id } : { name: 'projects' };
    case 'collection':
      if (id && sub === 'new') return { name: 'firstSelection', id };
      if (id && sub === 'refresh') return { name: 'refreshPlan', id };
      return id ? { name: 'collection', id } : { name: 'projects' };
    case 'changes':
      return id ? { name: 'changes', a: id, b: path[2] } : { name: 'projects' };
    case 'refresh':
      return id ? { name: 'refresh', id } : { name: 'projects' };
    case 'selection':
      if (!id) return { name: 'projects' };
      if (sub === 'comments') return { name: 'commentFetch', id };
      if (sub === 'ask') {
        return { name: 'askQuestion', id, from: query.get('from'), after: query.get('after'), question: query.get('q') ?? '', made: query.has('made') };
      }
      return sub === 'new'
        ? { name: 'newSelection', id, askAgain: more === 'ask-again', step: more === 'looser' || more === 'stricter' ? more : undefined, check: query.get('check') ?? undefined }
        : { name: 'selection', id };
    case 'scope-check':
      return id ? { name: 'scopeCheck', id } : { name: 'projects' };
    case 'analysis':
      return id ? { name: 'analysis', id, finding: sub ? Number(sub) : undefined } : { name: 'projects' };
    case 'comments':
      return id ? { name: 'comments', id } : { name: 'projects' };
    case 'analyses':
      return id && path[2] ? { name: 'sideBySide', a: id, b: path[2] } : { name: 'projects' };
    case 'combine':
      return id ? { name: 'combine', a: id, b: path[2], group: COMBINE_OPERATIONS.find((o) => o === path[3]) } : { name: 'projects' };
    case 'compare':
      return id && path[2] ? { name: 'compare', a: id, b: path[2] } : { name: 'projects' };
    case 'digest':
      return id ? { name: 'digest', id } : { name: 'library' };
    case 'library':
      return { name: 'library' };
    case 'prompts':
      return id ? { name: 'prompt', id } : { name: 'prompts' };
    default:
      return { name: 'projects' };
  }
}

export function navigate(path: string): void {
  window.location.hash = path.startsWith('#') ? path : `#/${path.replace(/^\//, '')}`;
}

// ---------------------------------------------------------------- status context

interface AppState {
  status: SetupStatus | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setStatus: (s: SetupStatus) => void;
}

const AppContext = createContext<AppState>({
  status: null,
  loading: true,
  refresh: async () => {},
  setStatus: () => {},
});

export const useApp = () => useContext(AppContext);

// ---------------------------------------------------------------- navigation

const SIDEBAR_KEY = 'bd.sidebar.collapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  active: (route: Route) => boolean;
}

const NAV: NavItem[] = [
  {
    to: 'projects',
    label: 'Projects',
    icon: <FolderKanban className="h-4 w-4 shrink-0" />,
    active: (r) => ['projects', 'project', 'merge', 'collection', 'firstSelection', 'refreshPlan', 'refresh', 'changes', 'selection', 'newSelection', 'askQuestion', 'analysis', 'scopeCheck', 'sideBySide', 'compare', 'combine', 'commentFetch', 'comments'].includes(r.name),
  },
  { to: 'new', label: 'New project', icon: <Plus className="h-4 w-4 shrink-0" />, active: (r) => r.name === 'new' },
  {
    to: 'library',
    label: 'Digests',
    icon: <BookOpen className="h-4 w-4 shrink-0" />,
    active: (r) => r.name === 'library' || r.name === 'digest',
  },
  {
    to: 'prompts',
    label: 'Prompts',
    icon: <Bookmark className="h-4 w-4 shrink-0" />,
    active: (r) => r.name === 'prompts' || r.name === 'prompt',
  },
  { to: 'setup', label: 'Setup', icon: <Settings className="h-4 w-4 shrink-0" />, active: (r) => r.name === 'setup' },
  {
    to: 'settings',
    label: 'Settings',
    icon: <SlidersHorizontal className="h-4 w-4 shrink-0" />,
    active: (r) => r.name === 'settings',
  },
];

function Brand({ compact }: { compact?: boolean }) {
  return (
    <a href="#/projects" className="flex items-center gap-2.5" aria-label="Digestgram">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent text-white">
        <Layers className="h-4 w-4" />
      </span>
      {compact ? null : <span className="text-[15px] font-semibold tracking-tight text-ink">Digestgram</span>}
    </a>
  );
}

function NavList({ route, compact }: { route: Route; compact?: boolean }) {
  return (
    <nav className={cx('flex flex-col gap-1', compact && 'items-center')}>
      {NAV.map((item) =>
        compact ? (
          <RailLink key={item.to} item={item} active={item.active(route)} />
        ) : (
          <a
            key={item.to}
            href={`#/${item.to}`}
            className={cx(
              'flex items-center gap-2.5 rounded-md px-3 py-2 text-[13.5px] transition-colors',
              item.active(route) ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-[#f3f0e9] hover:text-ink',
            )}
          >
            {item.icon}
            {item.label}
          </a>
        ),
      )}
    </nav>
  );
}

/**
 * One icon of the collapsed rail, with its label on hover. The tooltip sits outside the rail
 * (the column has no overflow clipping), so a 56 px column still reads as a full navigation.
 */
function RailLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <a
      href={`#/${item.to}`}
      aria-label={item.label}
      className={cx(
        'group relative flex h-9 w-9 items-center justify-center rounded-md transition-colors',
        active ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-[#f3f0e9] hover:text-ink',
      )}
    >
      {item.icon}
      <span
        role="tooltip"
        className="pointer-events-none absolute top-1/2 left-full z-50 ml-2 -translate-y-1/2 rounded-md bg-ink px-2 py-1 text-[12px] font-medium whitespace-nowrap text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {item.label}
      </span>
    </a>
  );
}

function StatusDot({ ok, label }: { ok: boolean | undefined; label: string }) {
  return (
    <span
      title={`${label}: ${ok ? 'connected' : 'not set up'}`}
      aria-label={`${label}: ${ok ? 'connected' : 'not set up'}`}
      className={cx('h-2 w-2 rounded-full', ok ? 'bg-ok' : 'bg-warn')}
    />
  );
}

function ConnectionsCard({ status }: { status: SetupStatus | null }) {
  const tgOk = status?.telegram.authorized;
  const orOk = status?.openrouter.hasKey;
  return (
    <div className="rounded-md border border-rule bg-card p-3">
      <p className="mb-2 text-[11px] font-semibold tracking-wider text-muted uppercase">Connections</p>
      <div className="space-y-1.5 text-[12.5px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">Telegram</span>
          {tgOk ? (
            <Pill tone="ok">
              <CheckCircle2 className="h-3 w-3" /> connected
            </Pill>
          ) : (
            <Pill tone="warn">
              <AlertTriangle className="h-3 w-3" /> not set up
            </Pill>
          )}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">OpenRouter</span>
          {orOk ? (
            <Pill tone="ok">
              <CheckCircle2 className="h-3 w-3" /> key set
            </Pill>
          ) : (
            <Pill tone="warn">
              <AlertTriangle className="h-3 w-3" /> no key
            </Pill>
          )}
        </div>
      </div>
    </div>
  );
}

function ModelList({ status }: { status: SetupStatus | null }) {
  if (!status) return null;
  return (
    <p className="px-1 text-[11.5px] leading-relaxed text-muted">
      writer <span className="font-mono text-ink/80">{breakableId(status.openrouter.models.writer)}</span>
      <br />
      reader <span className="font-mono text-ink/80">{breakableId(status.config.llm.readerModel || status.config.llm.filterModel)}</span>
      <br />
      jev <span className="font-mono text-ink/80">{breakableId(status.openrouter.models.jev)}</span>
    </p>
  );
}

/**
 * The desktop column in its two states. Collapsed it is a 56 px rail: logo, icons with
 * hover labels, connection dots and the toggle, all centred on one axis — nothing hangs off
 * the edge. Expanded it keeps the toggle in the footer, clear of the brand.
 */
function DesktopSidebar({
  route,
  status,
  version,
  collapsed,
  onToggle,
}: {
  route: Route;
  status: SetupStatus | null;
  version: string | null;
  collapsed: boolean;
  onToggle: () => void;
}) {
  if (collapsed) {
    return (
      <aside
        aria-label="Navigation"
        className="hidden w-14 shrink-0 flex-col items-center border-r border-rule bg-[#f7f5ef] py-4 md:sticky md:top-0 md:flex md:h-screen md:overflow-y-auto"
      >
        <Brand compact />
        <div className="mt-6 w-full">
          <NavList route={route} compact />
        </div>
        <div className="mt-auto flex flex-col items-center gap-3 pt-6">
          <div className="flex flex-col items-center gap-1.5" title="Connection status">
            <StatusDot ok={status?.telegram.authorized} label="Telegram" />
            <StatusDot ok={status?.openrouter.hasKey} label="OpenRouter" />
          </div>
          <AppVersion version={version} compact />
          <button
            type="button"
            onClick={onToggle}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-[#f3f0e9] hover:text-ink"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Navigation"
      className="hidden w-60 shrink-0 flex-col border-r border-rule bg-[#f7f5ef] px-4 py-5 md:sticky md:top-0 md:flex md:h-screen md:overflow-y-auto"
    >
      <div className="mb-6 px-2">
        <Brand />
      </div>
      <NavList route={route} />
      <div className="mt-auto space-y-3 pt-6">
        <ConnectionsCard status={status} />
        <ModelList status={status} />
        <AppVersion version={version} />
        <button
          type="button"
          onClick={onToggle}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-muted transition-colors hover:bg-[#f3f0e9] hover:text-ink"
        >
          <PanelLeftClose className="h-4 w-4" />
          Collapse
        </button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- shell

export function App() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.status());
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The version is fetched once; if the request fails the footer simply shows nothing.
  useEffect(() => {
    api.version().then((v) => setVersion(v.version), () => {});
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Navigating always closes the mobile drawer.
  useEffect(() => {
    setDrawerOpen(false);
  }, [route]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
      } catch {
        /* private mode: keep it in memory */
      }
      return next;
    });
  }, []);

  const value = useMemo<AppState>(() => ({ status, loading, refresh, setStatus }), [status, loading, refresh]);

  return (
    <AppContext.Provider value={value}>
      <div className="flex min-h-screen flex-col md:flex-row">
        {/* Mobile top bar */}
        <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-rule bg-[#f7f5ef] px-3 py-2.5 md:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
            className="cursor-pointer rounded-md p-1.5 text-ink hover:bg-[#f3f0e9]"
          >
            <Menu className="h-5 w-5" />
          </button>
          <a href="#/projects" className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent text-white">
              <Layers className="h-4 w-4" />
            </span>
            <span className="truncate text-[15px] font-semibold tracking-tight text-ink">Digestgram</span>
          </a>
          <span className="ml-auto flex items-center gap-1.5 pr-1">
            <StatusDot ok={status?.telegram.authorized} label="Telegram" />
            <StatusDot ok={status?.openrouter.hasKey} label="OpenRouter" />
          </span>
        </div>

        {drawerOpen ? (
          <div
            className="fixed inset-0 z-40 bg-black/30 md:hidden"
            aria-hidden
            onClick={() => setDrawerOpen(false)}
          />
        ) : null}

        {/*
          The drawer is its own element, separate from the desktop column: sharing one meant
          the open/closed translate utilities competed in the cascade and the drawer never
          slid in. The slide is an inline transform for the same reason.
        */}
        <aside
          aria-label="Navigation"
          aria-hidden={!drawerOpen}
          inert={!drawerOpen}
          style={{ transform: drawerOpen ? 'translateX(0)' : 'translateX(-100%)' }}
          className={cx(
            'fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-rule bg-[#f7f5ef] px-4 py-5 shadow-xl transition-transform duration-200 md:hidden',
            !drawerOpen && 'pointer-events-none',
          )}
        >
          <div className="mb-6 flex items-center justify-between px-2">
            <Brand />
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation"
              className="cursor-pointer rounded-md p-1.5 text-muted hover:bg-[#f3f0e9] hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <NavList route={route} />
          <div className="mt-auto space-y-3 pt-6">
            <ConnectionsCard status={status} />
            <ModelList status={status} />
            <AppVersion version={version} />
          </div>
        </aside>

        <DesktopSidebar route={route} status={status} version={version} collapsed={collapsed} onToggle={toggleCollapsed} />

        <main className="min-w-0 flex-1">
          {loading && !status ? (
            <div className="flex h-full items-center justify-center py-24">
              <Spinner className="h-5 w-5" />
            </div>
          ) : (
            <div className={cx('mx-auto w-full px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8', route.name === 'sideBySide' ? 'max-w-[100rem]' : 'max-w-5xl')}>
              <PageBoundary key={route.name}>
              <Suspense fallback={<Spinner className="h-5 w-5" />}>
              {route.name === 'setup' ? <SetupPage /> : null}
              {route.name === 'settings' ? <SettingsPage /> : null}
              {route.name === 'projects' ? <ProjectsPage /> : null}
              {route.name === 'new' ? <NewProjectPage key={route.check ?? ''} check={route.check} /> : null}
              {route.name === 'project' ? <ProjectPage id={route.id} /> : null}
              {route.name === 'run' ? <RunPage id={route.id} /> : null}
              {route.name === 'collection' ? <CollectionPage id={route.id} /> : null}
              {route.name === 'refreshPlan' ? <RefreshPlanPage key={route.id} id={route.id} /> : null}
              {route.name === 'changes' ? <ChangesPage key={`${route.a} ${route.b}`} a={route.a} b={route.b} /> : null}
              {route.name === 'refresh' ? <RefreshPage key={route.id} id={route.id} /> : null}
              {route.name === 'merge' ? <MergePage key={route.id} projectId={route.id} /> : null}
              {route.name === 'firstSelection' ? <FirstSelectionPage key={route.id} collectionId={route.id} /> : null}
              {route.name === 'selection' ? <SelectionPage id={route.id} /> : null}
              {route.name === 'newSelection' ? <NewSelectionPage key={`${route.id} ${route.askAgain} ${route.step} ${route.check}`} id={route.id} askAgain={route.askAgain} step={route.step} check={route.check} /> : null}
              {route.name === 'askQuestion' ? <AskQuestionPage
                  key={`${route.id} ${route.from ?? ''} ${route.after ?? ''} ${route.question} ${route.made}`}
                  id={route.id}
                  from={route.from}
                  after={route.after}
                  question={route.question}
                  made={route.made}
                /> : null}
              {route.name === 'scopeCheck' ? <ScopeCheckPage key={route.id} id={route.id} /> : null}
              {route.name === 'analysis' ? <AnalysisPage key={route.id} id={route.id} finding={route.finding} /> : null}
              {route.name === 'commentFetch' ? <CommentFetchPage key={route.id} id={route.id} /> : null}
              {route.name === 'comments' ? <CommentsPage key={route.id} id={route.id} /> : null}
              {route.name === 'sideBySide' ? <SideBySidePage key={`${route.a} ${route.b}`} a={route.a} b={route.b} /> : null}
              {route.name === 'compare' ? <ComparePage a={route.a} b={route.b} /> : null}
              {route.name === 'combine' ? <CombinePage key={route.a} first={route.a} second={route.b} group={route.group} /> : null}
              {route.name === 'digest' ? <DigestPage id={route.id} /> : null}
              {route.name === 'library' ? <LibraryPage /> : null}
              {route.name === 'prompts' ? <PromptsPage /> : null}
              {route.name === 'prompt' ? <PromptPageView key={route.id} id={route.id} /> : null}
              </Suspense>
              </PageBoundary>
            </div>
          )}
        </main>
      </div>
    </AppContext.Provider>
  );
}
