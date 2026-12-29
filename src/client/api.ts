import type { DigestLength, DigestPromptView, SuppliedDigest } from '../shared/digestLength';
import type { InterviewSummary } from '../shared/planner';
import type { WalkTopic, WalkTopicCost, WalkTopicSuggestion } from '../shared/walkTopic';
import type { Movable, SelectionPreview, StartedSelection } from '../shared/newSelection';
import type { SelectionSettings } from '../shared/selectionSettings';
import type {
  ChannelCandidate,
  ChannelRecord,
  ClaudeCodeStatus,
  Digest,
  DigestSummary,
  EffortChoice,
  GlobalSettings,
  ChatModels,
  ClaudeModels,
  UsageStop,
  Id,
  PostRecord,
  Project,
  ProjectBrief,
  ProjectSettings,
  ProjectSummary,
  RunSummary,
  SetupStatus,
} from '../shared/types';
import type { ChosenRole } from '../shared/subscription';
import type { Comparison } from '../shared/compare';
import type { Continuation } from '../shared/continuation';
import type { CollectionDetail, ProjectCollections, SelectionDetail } from '../shared/collections';
import type { MadeFrom } from '../shared/analyses';
import type { ChoiceRequest } from '../shared/findingChoice';
import { DELETABLE_PATHS, type DeletableKind, type Deletion, type DeletionList } from '../shared/deletion';
import type { AnalysisView, Column, FindingPost, FindingView, QuestionSummary } from '../shared/questions';
import type { ListedPrompt, PromptEntry, PromptPage } from '../shared/prompts';
import type { TrialView } from '../shared/trials';
import type { ColumnSuggestion, CostRange, QuestionBody, QuestionEstimate, QuestionFormData } from '../shared/questionForm';
import type { PostFilter, PostPage, PostScope } from '../shared/postPages';
import type { LookupChannel, LookupResult, RoundRequest, RoundResponse, SampleRequest, SampleResponse } from '../shared/planner';
import type { LastPost } from '../shared/silentChannel';
import { tokensOf, type Spent } from '../shared/subscription';

export interface SeedCandidate extends ChannelCandidate {
  recommended: boolean;
  reason: string;
  lastPost: LastPost;
  silent: boolean;
}

/** A failed call. `costUsd` is what it still cost: a model answered unusably, and the answer was paid for. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly costUsd?: number,
    /** The whole answer, where a refusal says more than its message. */
    readonly body?: unknown,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** What a failed call still cost, for the wizard's running planner spend. */
export const paidCost = (err: unknown): Spent =>
  err instanceof ApiError ? { costUsd: err.costUsd ?? 0, ...tokensOf((err.body ?? {}) as Spent) } : { costUsd: 0 };

/** Why a page can't show what its address names; an old link may lead to something deleted. */
export const loadFailure = (err: unknown): string =>
  err instanceof ApiError && err.status === 404 ? `${err.message} It may have been deleted.` : (err as Error).message;

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return answerOf<T>(path, await fetch(path, {
    ...init,
    // Only declare JSON when there is a body: Fastify rejects an empty body that claims
    // to be JSON, which would break bodyless POSTs such as "start run" and "cancel".
    headers: init?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
  }));
}

/** What an answer holds; a refusal is thrown. */
export async function answerOf<T>(path: string, res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Unexpected response from ${path}`);
    }
  }
  if (!res.ok) {
    const message = (data as { error?: string }).error ?? `Request failed (${res.status})`;
    throw new ApiError(message, (data as { costUsd?: number }).costUsd, data, res.status);
  }
  return data as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  status: () => request<SetupStatus>('/api/status'),
  version: () => request<{ version: string }>('/api/version'),

  // setup
  claudeCode: () => request<ClaudeCodeStatus>('/api/setup/claude-code'),
  testClaudeCode: () => post<ClaudeCodeStatus>('/api/setup/claude-code/test'),
  saveTelegramCredentials: (apiId: string, apiHash: string) =>
    post<SetupStatus>('/api/setup/telegram/credentials', { apiId, apiHash }),
  sendCode: (phone: string) => post<{ ok: boolean; isCodeViaApp: boolean }>('/api/setup/telegram/send-code', { phone }),
  verifyCode: (code: string) =>
    post<{ ok: boolean; needsPassword: boolean; hint: string | null; status: SetupStatus }>(
      '/api/setup/telegram/verify-code',
      { code },
    ),
  verifyPassword: (password: string) => post<{ ok: boolean; status: SetupStatus }>('/api/setup/telegram/verify-password', { password }),
  logout: () => post<SetupStatus>('/api/setup/telegram/logout'),
  saveOpenRouterKey: (apiKey: string) =>
    post<{
      ok: boolean;
      error?: string;
      verification?: {
        key: { label: string; usageUsd: number | null; limitUsd: number | null } | null;
        chat: { model: string; ok: boolean; latencyMs: number; error?: string };
        decisions: { model: string; ok: boolean; latencyMs: number; answer?: unknown; error?: string };
      };
      status: SetupStatus;
    }>('/api/setup/openrouter', { apiKey }),
  verifyModels: () => post<NonNullable<Awaited<ReturnType<typeof api.saveOpenRouterKey>>['verification']>>('/api/setup/verify'),
  models: () => request<{ chat: ModelInfo[]; decisions: ModelInfo[] }>('/api/models'),

  // global settings
  chatModels: () => request<ChatModels>('/api/settings/chat-models'),
  saveChatModels: (source: ChatModels['source']) => post<ChatModels>('/api/settings/chat-models', { source }),
  claudeModels: () => request<ClaudeModels>('/api/settings/claude-models'),
  saveClaudeModel: (role: ChosenRole, model: string | null) => post<ClaudeModels>('/api/settings/claude-models', { role, model }),
  usageStop: () => request<UsageStop>('/api/settings/usage-stop'),
  saveUsageStop: (patch: Partial<Pick<UsageStop, 'on' | 'percent'>>) => post<UsageStop>('/api/settings/usage-stop', patch),
  settings: () => request<GlobalSettings>('/api/settings'),
  saveSettings: (patch: Partial<Record<'reasoningEffort' | 'plannerReasoningEffort' | 'readerReasoningEffort' | 'reconcilerReasoningEffort', EffortChoice | null>>) =>
    post<GlobalSettings>('/api/settings', patch),

  // telegram
  searchChannels: (q: string, limit = 20) =>
    request<{ results: ChannelCandidate[] }>(`/api/telegram/search?q=${encodeURIComponent(q)}&limit=${limit}`),

  // planner
  lookup: (description: string) => post<LookupResult>('/api/planner/lookup', { description }),
  round: (input: RoundRequest) => post<RoundResponse>('/api/planner/round', input),
  sample: (input: SampleRequest) => post<SampleResponse>('/api/planner/sample', input),
  walkTopicSuggestion: (input: { description: string; lookup: LookupResult; summary: InterviewSummary }) =>
    post<WalkTopicSuggestion>('/api/planner/walk-topic', input),
  walkTopicCost: (projectId: Id) => request<{ cost: WalkTopicCost | null }>(`/api/projects/${projectId}/walk-topic-cost`),
  suggestSeeds: ({ channels, ...input }: {
    description: string;
    topicStatement: string;
    keywords: string[];
    coverage?: string[];
    channels?: LookupChannel[];
    lookbackHours: number;
    limit?: number;
  }) =>
    post<{ candidates: SeedCandidate[]; keywordsUsed: string[]; model: string | null }>('/api/planner/seeds', {
      ...input,
      // The server works out which are silent: the lookup judged by the default window, not by this one.
      channels: channels?.map(({ silent: _, ...c }) => c),
    }),

  // projects
  projects: () => request<{ projects: ProjectSummary[] }>('/api/projects'),
  createProject: (input: {
    name: string;
    brief: ProjectBrief;
    seeds: Project['seeds'];
    settings: ProjectSettings;
    walkTopic?: WalkTopic | null;
  }) => post<{ project: Project }>('/api/projects', input),
  project: (id: Id) => request<{ project: Project; runs: RunSummary[]; digests: DigestSummary[] }>(`/api/projects/${id}`),
  updateProject: (id: Id, patch: Partial<Pick<Project, 'name' | 'brief' | 'seeds' | 'settings'>> & { walkTopic?: WalkTopic | null }) =>
    request<{ project: Project }>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),

  // collections and selections
  projectCollections: (id: Id) => request<ProjectCollections>(`/api/projects/${id}/collections`),
  collection: (id: Id) => request<{ collection: CollectionDetail }>(`/api/collections/${id}`),
  selection: (id: Id) => request<{ selection: SelectionDetail }>(`/api/selections/${id}`),
  compare: (a: Id, b: Id) => request<{ compare: Comparison }>(`/api/compare/${a}/${b}`),
  postPage: (scope: PostScope, filter: PostFilter, after?: string) => {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries({ ...filter, after })) if (value !== undefined && value !== '') query.set(name, String(value));
    const base =
      'selectionId' in scope
        ? `/api/selections/${scope.selectionId}`
        : 'compare' in scope
          ? `/api/compare/${scope.compare[0]}/${scope.compare[1]}`
          : `/api/collections/${scope.collectionId}`;
    return request<PostPage>(`${base}/posts?${query}`);
  },

  previewSelection: (from: Id, changes: Partial<SelectionSettings> & { moved?: Movable; askAgain?: boolean; apply?: boolean }) =>
    post<{ preview: SelectionPreview }>(`/api/selections/${from}/preview`, changes),
  makeSelection: (from: Id, changes: SelectionSettings & { name?: string; askAgain?: boolean; shownPosts?: number; apply?: boolean; madeFor?: { checkId: string; language?: string; models?: object } }) =>
    post<StartedSelection>(`/api/selections/${from}/selections`, changes),

  // names and deleting
  rename: (kind: Exclude<DeletableKind, 'analysis' | 'comment_set'>, id: Id, name: string) =>
    request<{ ok: boolean }>(`/api/${DELETABLE_PATHS[kind]}/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deletion: (kind: DeletableKind, id: Id) => request<Deletion>(`/api/${DELETABLE_PATHS[kind]}/${id}/deletion`),
  deletePart: (kind: DeletableKind, id: Id, token: string) =>
    request<{ deleted: DeletionList }>(`/api/${DELETABLE_PATHS[kind]}/${id}`, { method: 'DELETE', body: JSON.stringify({ token }) }),

  // analyses
  writeDigest: (selectionId: Id, length?: DigestLength) => post<{ runId: Id }>(`/api/selections/${selectionId}/digests`, { length }),
  digestPrompt: (of: 'projects' | 'selections', id: Id) => request<DigestPromptView>(`/api/${of}/${id}/digest-prompt`),
  askQuestion: (selectionId: Id, body: QuestionBody) => post<{ runId: Id; analysisId: Id }>(`/api/selections/${selectionId}/analyses`, body),
  questionForm: (selectionId: Id, from: Id | null, after: string | null = null, made = false) => {
    const query = new URLSearchParams({ ...(from ? { from } : {}), ...(after ? { after } : {}), ...(made ? { made: '1' } : {}) }).toString();
    return request<{ form: QuestionFormData }>(`/api/selections/${selectionId}/question-form${query ? `?${query}` : ''}`);
  },
  startTrial: (selectionId: Id, body: QuestionBody & { draw: number }) =>
    post<{ runId: Id; trialId: Id }>(`/api/selections/${selectionId}/trials`, body),
  trial: (id: Id) => request<{ trial: TrialView }>(`/api/trials/${id}`),
  questionEstimate: (selectionId: Id, body: QuestionBody & { draw?: number }) =>
    post<{ estimate: QuestionEstimate }>(`/api/selections/${selectionId}/question-estimate`, body),
  suggestColumns: (selectionId: Id, question: string, hideOrigin: boolean) =>
    post<{ suggestion: ColumnSuggestion }>(`/api/selections/${selectionId}/column-suggestion`, { question, ...(hideOrigin ? { hideOrigin } : {}) }),
  writeAnswer: (id: Id) => post<{ runId: Id }>(`/api/analyses/${id}/answer`, {}),
  missingPartsCost: (id: Id) => request<CostRange>(`/api/analyses/${id}/missing-parts`),
  readMissingParts: (id: Id) => post<{ runId: Id }>(`/api/analyses/${id}/missing-parts`, {}),
  questions: (of: 'selections' | 'projects', id: Id) => request<{ analyses: QuestionSummary[] }>(`/api/${of}/${id}/analyses`),
  analysis: (id: Id) => request<{ analysis: AnalysisView }>(`/api/analyses/${id}`),
  findings: (id: Id) => request<{ findings: FindingView[] }>(`/api/analyses/${id}/findings`),
  findingPost: (id: Id, number: number) => request<{ post: FindingPost }>(`/api/analyses/${id}/findings/${number}/post`),
  setExcluded: (id: Id, excluded: boolean, numbers: number[], reason?: string) =>
    post<{ changed: number[] }>(`/api/analyses/${id}/findings/${excluded ? 'exclude' : 'include'}`, { numbers, ...(reason === undefined ? {} : { reason }) }),
  rewriteCost: (id: Id) => request<CostRange>(`/api/analyses/${id}/rewrite`),
  writeAgain: (id: Id) => post<{ runId: Id; analysisId: Id }>(`/api/analyses/${id}/rewrite`, {}),
  selectionFromFindings: (id: Id, choice: ChoiceRequest) =>
    post<{ selectionId: Id; posts: number; withoutPost: number; excludedLeftOut: number }>(`/api/analyses/${id}/selection`, choice),
  madeFrom: (digestId: Id) => request<{ madeFrom: MadeFrom | null }>(`/api/digests/${digestId}/made-from`),

  // prompts
  prompts: () => request<{ prompts: ListedPrompt[]; digest: SuppliedDigest }>('/api/prompts'),
  prompt: (id: Id) => request<PromptPage>(`/api/prompts/${id}`),
  savePrompt: (body: { name: string; values?: QuestionBody; fromAnalysis?: Id; copyOf?: Id }) => post<{ prompt: PromptEntry }>('/api/prompts', body),
  changePrompt: (id: Id, patch: { name?: string; values?: QuestionBody }) =>
    request<{ prompt: PromptEntry }>(`/api/prompts/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  promptToOriginal: (id: Id) => post<{ prompt: PromptEntry }>(`/api/prompts/${id}/original`, {}),
  deletePrompt: (id: Id) => request<{ ok: boolean }>(`/api/prompts/${id}`, { method: 'DELETE' }),

  // runs
  startRun: (projectId: Id, lookbackHours?: number, thenRun?: string, digestLength?: DigestLength) =>
    post<{ runId: Id }>(`/api/projects/${projectId}/runs`, { lookbackHours, thenRun, digestLength }),
  run: (id: Id) => request<{ run: RunSummary; channels: ChannelRecord[]; edges: { from: string; to: string }[] }>(`/api/runs/${id}`),
  runs: (projectId?: Id) => request<{ runs: RunSummary[] }>(`/api/runs${projectId ? `?projectId=${projectId}` : ''}`),
  posts: (id: Id, stage: string, channel?: string) =>
    request<{ posts: PostRecord[] }>(
      `/api/runs/${id}/posts?stage=${stage}${channel ? `&channel=${encodeURIComponent(channel)}` : ''}`,
    ),
  continuation: (id: Id) => request<Continuation>(`/api/runs/${id}/continue`),
  continueRun: (id: Id) => post<{ runId: Id }>(`/api/runs/${id}/continue`),
  cancelRun: (id: Id) => post<{ ok: boolean }>(`/api/runs/${id}/cancel`),

  // digests
  digests: (projectId?: Id) => request<{ digests: DigestSummary[] }>(`/api/digests${projectId ? `?projectId=${projectId}` : ''}`),
  digest: (id: Id) => request<{ digest: Digest }>(`/api/digests/${id}`),
  deleteDigest: (id: Id) => request<{ ok: boolean }>(`/api/digests/${id}`, { method: 'DELETE' }),
};

export interface ModelInfo {
  id: string;
  name: string;
  contextLength: number;
  maxOutput?: number | null;
  promptPrice: number | null;
  completionPrice: number | null;
  description: string;
}
