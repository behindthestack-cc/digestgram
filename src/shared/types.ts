import type { DigestOriginCounts } from './origin.js';
import type { ChosenRole } from './subscription.js';
// Shared domain types (server + client). No runtime imports here.

import type { ProjectScopeSettings } from './scopeSettings.js';
import type { DigestLength } from './digestLength.js';
import type { CommentCount, Reactions } from './postCounts.js';
import type { ThresholdOrigin } from './selectionThresholds.js';
import type { RunThen } from './thenRun.js';
import type { WalkTopic } from './walkTopic.js';

export type Id = string;

// ---------------------------------------------------------------- setup

export interface TelegramStatus {
  hasCredentials: boolean;
  credentialsSource: 'env' | 'app' | null;
  authorized: boolean;
  phone: string | null;
  user: { id: string; username: string | null; firstName: string | null; premium: boolean } | null;
  pendingAuth: boolean;
}

export interface OpenRouterStatus {
  hasKey: boolean;
  keySource: 'env' | 'app' | null;
  models: { planner: string; filter: string; writer: string; jev: string };
}

/** Whether the Claude subscription can be used. `untested`: logged in, and no request has been made. */
export type ClaudeCodeStatus = { plan: string | null } & (
  | { state: 'not-installed' | 'not-logged-in' | 'untested' | 'working' }
  | { state: 'not-answering'; why: 'outdated' | 'refused' | 'paid-login' | 'no-reply' }
  /** `until` in seconds since 1970, where Claude Code says when the limit resets. */
  | { state: 'not-answering'; why: 'usage-limit'; until?: number }
);

export type ModelSource = 'openrouter' | 'claude';

/** The switch “Chat models” of Settings. */
export interface ChatModels {
  source: ModelSource;
}

/** The usage stop as Settings shows it. */
export interface UsageStop {
  on: boolean;
  percent: number;
  /** The used share of the weekly limit, from 0 to 1; null while it isn't known. */
  used: number | null;
  /** Seconds since 1970. */
  resetsAt: number | null;
  /** Until when a reached limit, or paid extra usage, holds back every request, in seconds since 1970; null while none does. */
  reachedUntil: number | null;
  /** How many requests of jobs can be on their way when the stop comes. */
  atOnce: number;
}

export interface SetupStatus {
  telegram: TelegramStatus;
  openrouter: OpenRouterStatus;
  ready: boolean;
  config: PublicConfig;
}

export interface PublicConfig {
  crawl: {
    maxDepth: number;
    maxSimilarPerChannel: number;
    maxChannelsTotal: number;
    postsPerChannel: number;
    lookbackHours: number;
    expandMinKeptPosts: number;
    expandMinChannelScore: number;
  };
  prefilter: {
    minTextLength: number;
    minViews: number;
    dropForwards: boolean;
    dropAdPatterns: boolean;
    nearDuplicateThreshold: number;
    languages: string[];
  };
  jev: {
    enabled: boolean;
    model: string;
    relevanceThreshold: number;
    minSignal: number;
    maxPostsPerRequest: number;
  };
  /** The second model of the scope check. */
  scopeCheck: { readerModel: string };
  /** The thresholds of a new selection, and where each comes from; `jev` holds the walk's. */
  selection: {
    relevanceThreshold: number;
    minSignal: number;
    from: { relevanceThreshold: ThresholdOrigin; minSignal: ThresholdOrigin };
  };
  llm: {
    plannerModel: string;
    filterModel: string;
    /** Empty means the filter model. */
    proofreadModel: string;
    /** Empty means the filter model. */
    readerModel: string;
    /** Empty means the writer model. */
    reconcilerModel: string;
    writerModel: string;
    /** Output budget of the writer, thinking included. */
    writerMaxTokens: number;
    filterStage: 'auto' | 'always' | 'never';
    autoSkipFilterMaxChars: number;
    temperature: number;
    /** Default reasoning effort for new projects (null = send nothing). */
    reasoningEffort: ReasoningEffort | null;
    /** Effort for the planner's lookup, interview rounds and summary (null = send nothing). */
    plannerReasoningEffort: ReasoningEffort | null;
    /** Effort of every reader, of a question and of a digest (null = send nothing). */
    readerReasoningEffort: ReasoningEffort | null;
    /** Effort of the reconciler of a question (null = send nothing). */
    reconcilerReasoningEffort: ReasoningEffort | null;
  };
  digest: {
    language: string;
    maxItemsForWriter: number;
    sections: string[];
  };
  telegram: { joinPublicChannels: boolean; maxJoinsPerRun: number };
}

// ---------------------------------------------------------------- channels & posts

export interface ChannelCandidate {
  tgId: string;
  username: string | null;
  title: string;
  participants: number | null;
  verified: boolean;
  about?: string | null;
}

export type ChannelStatus =
  | 'queued'
  | 'skipped'
  | 'joined'
  | 'fetched'
  | 'gated_out'
  | 'expanded'
  | 'failed';

export interface ChannelRecord {
  tgId: string;
  username: string | null;
  title: string;
  about: string | null;
  participants: number | null;
  depth: number;
  discoveredVia: string | null;
  status: ChannelStatus;
  score: number | null;
  reason: string | null;
  stats: ChannelStats;
}

export interface ChannelStats {
  postsFetched: number;
  postsAfterPrefilter: number;
  postsAfterJev: number;
  meanRelevance: number;
  meanSignal: number;
  keptRatio: number;
}

export interface PostRecord {
  id: number;
  channelTgId: string;
  channelTitle?: string;
  channelUsername?: string | null;
  msgId: number;
  date: number;
  text: string;
  views: number;
  forwards: number;
  isForward: boolean;
  hasMedia: boolean;
  links: string[];
  comments: CommentCount;
  reactions: Reactions;
  url: string;
  prefilter: 'keep' | 'drop';
  prefilterReason: string | null;
  jev: JevVerdict | null;
  llm: LlmVerdict | null;
}

/** What Jev said about a post. Kept apart from the judgement, so that it can be judged again. */
export interface JevAnswer {
  relevance: number;
  signal: number;
  kind: string | null;
}

/** What thresholds made of an answer, or why there is none (see verdicts.ts). */
export interface JevJudgement {
  keep: boolean;
  reason: string | null;
}

export interface JevVerdict extends JevAnswer, JevJudgement {}

export interface LlmVerdict {
  keep: boolean;
  gist: string;
  topic: string;
  importance: number;
}

// ---------------------------------------------------------------- planner

/** How an interview answer was given. */
export type AnswerHow = 'recommended' | 'own' | 'doesnt_matter';

/** The setting or brief field an interview question's answer fills. */
export const QUESTION_TARGETS = [
  'settings.language',
  'brief.coverage',
  'brief.filterRules',
  'brief.sections',
  'brief.topic',
  'context',
] as const;
export type QuestionTarget = (typeof QUESTION_TARGETS)[number];

export interface InterviewAnswer {
  questionId: string;
  question: string;
  answer: string;
  /** The interview round the answer was given in. */
  round?: number;
  how?: AnswerHow;
  target?: QuestionTarget;
}

export interface ProjectBrief {
  description: string;
  answers: InterviewAnswer[];
  keywords: string[];
  /** One sentence, in the digest language. */
  topicStatement: string;
  /** Ranked, most important first, at most five. */
  coverage?: string[];
  sections?: string[];
  /** "Drop posts that ..." rules. */
  filterRules?: string[];
  sourceNote?: string;
  roundNotes?: string[];
  /** Legacy key: read as the filter rules when `filterRules` is absent. */
  exclusions?: string[];
}

export interface Seed {
  tgId: string;
  username: string | null;
  title: string;
  participants: number | null;
}

export interface Project {
  /** Where the walk goes, when that is broader than the brief's criteria. Absent when the criteria are used for both. */
  walkTopic?: WalkTopic;
  id: Id;
  name: string;
  brief: ProjectBrief;
  seeds: Seed[];
  settings: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary extends Project {
  runCount: number;
  digestCount: number;
}

export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high';

/** An effort as offered in the global settings; 'none' sends no `reasoning` field at all. */
export type EffortChoice = ReasoningEffort | 'none';

export interface GlobalSettings {
  /** Effective default for every chat call without its own effort (filter, writer, seeds). */
  reasoningEffort: EffortChoice;
  /** Effective effort for the planner's lookup, interview rounds and summary. */
  plannerReasoningEffort: EffortChoice;
  /** Effective effort of every reader, of a question and of a digest. */
  readerReasoningEffort: EffortChoice;
  /** Effective effort of the reconciler of a question. */
  reconcilerReasoningEffort: EffortChoice;
  /** Whether each value comes from the app (stored in SQLite) or from config/config.yaml. */
  source: { reasoningEffort: 'app' | 'yaml'; plannerReasoningEffort: 'app' | 'yaml'; readerReasoningEffort: 'app' | 'yaml'; reconcilerReasoningEffort: 'app' | 'yaml' };
  /** What config/config.yaml says, so the UI can offer "back to the file". */
  yaml: { reasoningEffort: EffortChoice; plannerReasoningEffort: EffortChoice; readerReasoningEffort: EffortChoice; reconcilerReasoningEffort: EffortChoice };
}

export interface ProjectSettings {
  depth: number;
  lookbackHours: number;
  postsPerChannel: number;
  maxChannelsTotal: number;
  maxSimilarPerChannel: number;
  language: string;
  /** How hard the reasoning models think for this project (defaults to llm.reasoningEffort). */
  reasoningEffort?: ReasoningEffort;
  /** What “Run now” runs on the selection, as last chosen: `nothing`, `digest` or a prompt's id. Absent is the digest. */
  thenRun?: string;
  /** The length of the last digest, as chosen (#112). Absent is medium. */
  digestLength?: DigestLength;
  /** The project's own instructions for the digest. Absent is the app's, which may be improved. */
  digestInstructions?: string;
  /** The scope check's own values of this project (#148). */
  scopeCheck?: ProjectScopeSettings;
}

// ---------------------------------------------------------------- runs

export type RunPhase =
  | 'comments'
  | 'judge'
  | 'queued'
  | 'resolve_seeds'
  | 'crawl'
  | 'jev'
  | 'llm_filter'
  | 'write'
  | 'proofread'
  | 'render'
  | 'select'
  | 'read'
  | 'reconcile'
  | 'merge'
  | 'combine'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface RunFunnel {
  channelsDiscovered: number;
  channelsFetched: number;
  channelsExpanded: number;
  channelsGatedOut: number;
  postsFetched: number;
  postsAfterPrefilter: number;
  postsAfterJev: number;
  /** Posts the writer's digest was to be made from: up to 0.5.0 those the filter model kept. */
  postsAfterLlm: number;
  /** Posts given to the writer, in full or as a gist. */
  postsInDigest: number;
  /** Of those, the ones given in full and as a gist (#105); absent on runs before. */
  postsInFull?: number;
  postsAsGist?: number;
}

export interface RunCost {
  jevCalls: number;
  jevInputTokens: number;
  jevCostUsd: number;
  chatCalls: number;
  chatInputTokens: number;
  chatOutputTokens: number;
  chatCostUsd: number;
  totalUsd: number;
  /** Used on the Claude subscription, which costs no dollars; absent where nothing was asked there. */
  subscriptionTokens?: number;
}

/**
 * What a walk with a walk topic of its own keeps apart. The run's funnel and its selection are those
 * of the criteria as soon as `asked` is there; until then they are the walk's.
 */
export interface WalkTopicStats {
  /** The selection that holds the walk's answers. */
  selectionId: Id;
  /** The walk's numbers, kept when the criteria are asked about. */
  asked?: { kept: number; jevCalls: number; jevInputTokens: number; jevCostUsd: number };
}

export interface RunStats {
  /** The scope check that a run of that kind made. */
  scopeCheckId?: Id;
  /** Of a scope check of a selection's criteria (#148). */
  scopeCheckAbout?: 'criteria';
  funnel: RunFunnel;
  cost: RunCost;
  depthReached: number;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  llmFilterUsed: boolean;
  models: { planner: string; filter: string; writer: string; jev: string; reader?: string; reconciler?: string };
  /** The app version that ran this run. Absent on runs stored before the stamp. */
  appVersion?: string;
  /** Of a digest that wasn't written because no further request would be answered. */
  stopped?: true;
  /** Of a digest that goes on from a stopped one: that run, and what it and those before it cost. */
  continues?: { runId: Id; costUsd: number; subscriptionTokens?: number };
  /** The window this run read, in hours. Absent on runs stored before it was recorded. */
  lookbackHours?: number;
  /** What a job that asks Jev expected before it started; absent on other runs. */
  estimate?: { posts: number; requests: number; reused: number; costUsd: number | null; costHighUsd?: number | null };
  /** How far a question got: its posts and parts, those read and failed, and the findings. */
  reading?: { posts: number; postsRead: number; parts: number; partsFailed: number; findings: number; note?: string };
  /** A job that only writes a question's answer again: it reads no post. */
  writingOnly?: boolean;
  /** A job that writes what changed since an earlier analysis (#164): no job of the analysis' own reading or answer. */
  changeAnswer?: true;
  /**
   * How far a fetch of comments got: its posts, those it is done with, the comments it has, and the posts they are under.
   * `requests`: how often it asked Telegram, for the numbers of comments too; absent on runs stored before it was counted.
   */
  comments?: { posts: number; done: number; read: number; postsWithComments: number; requests?: number };
  /** How far Jev is with comments: those to ask about, those asked, and those of them without an answer. */
  judging?: { comments: number; done: number; without: number };
  /** What “Run now” runs on the selection; absent for the digest (#114). */
  thenRun?: RunThen;
  /** The length of the digest this run wrote, when it isn't medium (#112). */
  digestLength?: DigestLength;
  /** The prompt that a question's run asked as it is, without changes (#114). */
  promptId?: string;
  /** Only for a walk with a walk topic of its own; see the type. */
  walkTopic?: WalkTopicStats;
  /** Only of a merge (#159): the collections it puts together, their short names, and what it made. */
  merge?: { sources: Id[]; names: string[]; posts?: number; channels?: number };
  /**
   * Only of a combination of two selections (#160): the two and their collections, the operation,
   * their short names, those of the collections where a merge is needed, and what it made.
   */
  combine?: { sides: Id[]; collections: Id[]; operation: string; names: string[]; collectionNames?: string[]; name?: string; posts?: number };
}

export type RunResult = 'collection' | 'selection' | 'walk_selection' | 'digest' | 'analysis' | 'comment_set';

export interface RunSummary {
  id: Id;
  projectId: Id;
  projectName: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  phase: RunPhase;
  stats: RunStats;
  error: string | null;
  digestId: Id | null;
  createdAt: string;
  /** What the run did: walked and wrote a digest, made a selection, wrote a digest, asked a question, tried one or fetched comments. */
  kind: 'walk' | 'selection' | 'digest' | 'question' | 'trial' | 'comments' | 'scope_check' | 'merge' | 'combine';
  /** What the run made. */
  collectionId: Id | null;
  selectionId: Id | null;
  analysisId: Id | null;
  /** The comment set a fetch of comments made. */
  commentSetId?: Id;
  /** What this run made or read and was deleted since. Absent ids alone don't tell that for a digest. */
  deleted?: RunResult[];
}

export interface RunEvent {
  id: number;
  ts: number;
  type:
    | 'phase'
    | 'channel'
    | 'posts'
    | 'prefilter'
    | 'jev'
    | 'llm'
    | 'expand'
    | 'log'
    | 'cost'
    | 'done'
    | 'error';
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  data?: Record<string, unknown>;
}

// ---------------------------------------------------------------- digest

export type DigestBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'bullets'; items: string[] }
  | {
      type: 'quote';
      /** The post's wording, or its translation where `original` is there. */
      text: string;
      postId?: string;
      // The rest is there from 0.6.0, when quotes are checked against their post (#118).
      /** The post's wording, where `text` is a translation of it. */
      original?: string;
      /** The language of the post's wording, where it isn't the digest's and the code knows it. */
      language?: string;
      /** Where the post's wording lies in the stored text of the post. */
      start?: number;
      end?: number;
    }
  | { type: 'callout'; title: string; text: string }
  | { type: 'numbered'; items: string[] };

export interface DigestSection {
  id: string;
  heading: string;
  blocks: DigestBlock[];
}

export interface DigestDoc {
  title: string;
  subtitle: string;
  summary: string;
  themes: string[];
  sections: DigestSection[];
  notable: { postId: string; why: string }[];
}

export interface DigestMeta {
  projectName: string;
  topicStatement: string;
  windowFrom: string;
  windowTo: string;
  channelsCount: number;
  postsConsidered: number;
  postsInDigest: number;
  /** `filter` is the filter model of a digest up to 0.5.0, `reader` the readers' of a later one. */
  models: { writer: string; filter: string | null; reader?: string; jev: string | null };
  /** Why posts weren't read by a reader, when some weren't; absent otherwise. */
  note?: string;
  /** Only of a short or a long digest, whose document says so; a medium one's is as before (#112). */
  length?: DigestLength;
  costUsd: number;
  subscriptionTokens?: number;
  generatedAt: string;
  depth: number;
  /** Of a combined selection only (#162): what the writer had of each side, and cited. */
  origins?: { names: string[]; posts: DigestOriginCounts[] };
  /** The app version that wrote this digest. Absent on digests stored before the stamp. */
  appVersion?: string;
}

export interface DigestSummary {
  id: Id;
  projectId: Id;
  projectName: string;
  runId: Id;
  title: string;
  subtitle: string;
  summary: string;
  meta: DigestMeta;
  createdAt: string;
  /** How long it was asked to be; absent in a digest from before the lengths (#112). */
  length?: DigestLength;
}

export interface Digest extends DigestSummary {
  html: string;
  doc: DigestDoc;
}

/** The Claude model of each role, without the source; `on` while the switch of the chat models is on Claude. */
export interface ClaudeModels {
  on: boolean;
  roles: Record<ChosenRole, { model: string; usual: string }>;
}
