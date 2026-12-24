import { countWords } from '../../shared/words.js';
import { truncate } from '../util.js';
import type { AppConfig } from '../config.js';
import type { Usage } from '../llm.js';
import type { ChannelRecord, LlmVerdict, PostRecord } from '../../shared/types.js';
import type { FilterInput } from './llmFilter.js';
import type { WriterInput, WriterPost } from './writer.js';

/**
 * Digest corpus selection: from a run's surviving posts, decide what the writer model
 * reads. Ranks the posts, decides whether the filter model runs, keeps what it keeps (or
 * falls back to every surviving post), and builds the writer selection and channel list.
 * Pure computation behind two ports: it never touches the database.
 */

/** The run's error when no post survived the prefilter and the Jev. */
export const NO_SURVIVORS_MESSAGE =
  'No posts survived filtering. Widen the lookback window, add more seeds, or lower the Jev thresholds in config.yaml.';

/** The same when posts are without an answer: they weren't dropped, and other thresholds don't bring them back. */
export const noSurvivorsMessage = (withoutAnswer: number): string =>
  withoutAnswer === 0
    ? NO_SURVIVORS_MESSAGE
    : `No posts survived filtering. ${countWords(withoutAnswer, 'post is', 'posts are')} without an answer from Jev, because a request failed or Jev refused ${withoutAnswer === 1 ? 'it' : 'them'}. ` +
      'The log says what failed. Run again before you change the window, the seeds or the thresholds.';

/** The filter model sees at most this many of the ranked surviving posts. */
export const FILTER_INPUT_CAP = 400;
/** Chars charged against the writer budget per post on top of its text and gist. */
export const POST_OVERHEAD_CHARS = 160;

/** Length of the mechanical gist of a post the filter model gave no verdict. */
export const MECHANICAL_GIST_CHARS = 160;

/** The five knobs the selection reads, narrowed from the config. */
export type CorpusSettings = Pick<AppConfig['llm'], 'filterStage' | 'autoSkipFilterMaxChars' | 'writerMaxInputChars'> &
  Pick<AppConfig['digest'], 'maxItemsForWriter' | 'writerPostChars'>;

/** The selection settings of a config; a replay forces the stage. */
export function corpusSettings(cfg: AppConfig, filterStage?: CorpusSettings['filterStage']): CorpusSettings {
  return {
    filterStage: filterStage ?? cfg.llm.filterStage,
    autoSkipFilterMaxChars: cfg.llm.autoSkipFilterMaxChars,
    writerMaxInputChars: cfg.llm.writerMaxInputChars,
    maxItemsForWriter: cfg.digest.maxItemsForWriter,
    writerPostChars: cfg.digest.writerPostChars,
  };
}

export interface FilterCallbacks {
  onBatch: (info: { batch: number; total: number; kept: number }) => void;
  onBatchError: (info: { batch: number; total: number; error: string }) => void;
}

export interface FilterResult {
  verdicts: Map<string, LlmVerdict>;
  calls: number;
  usage: Usage;
}

export type FilterPort = (inputs: FilterInput[], callbacks: FilterCallbacks) => Promise<FilterResult>;

export interface CorpusReporter extends FilterCallbacks {
  filterStarted(): void;
  event(level: 'info' | 'warn', message: string, data?: Record<string, unknown>): void;
}

export interface CorpusPorts {
  filter: FilterPort;
  reporter: CorpusReporter;
}

export interface CorpusInput {
  /** Surviving posts in `listPosts` order; any `llm` field on them is ignored. */
  posts: PostRecord[];
  channels: ChannelRecord[];
  settings: CorpusSettings;
}

export interface StoredVerdict {
  channelTgId: string;
  msgId: number;
  verdict: LlmVerdict;
}

export interface CorpusOutput {
  corpus: PostRecord[];
  selection: WriterPost[];
  channels: WriterInput['channels'];
  filterUsed: boolean;
  calls: number;
  usage: Usage;
  /** Every verdict the filter port returned, in surviving-post order. */
  verdicts: StoredVerdict[];
}

export const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

/** The key a post goes by in the filter port, the writer selection and the stored sources. */
export function postKey(p: { channelTgId: string; msgId: number }): string {
  return `${p.channelTgId}:${p.msgId}`;
}

function rank(p: PostRecord): number {
  return 0.55 * (p.jev?.signal ?? 0) + 0.45 * (p.jev?.relevance ?? 0);
}

export async function selectDigestCorpus(input: CorpusInput, ports: CorpusPorts): Promise<CorpusOutput> {
  const { settings, channels } = input;
  const { reporter } = ports;
  const survivors: PostRecord[] = input.posts.map((p) => ({ ...p, llm: null }));
  survivors.sort((a, b) => rank(b) - rank(a) || b.views - a.views);

  let corpus = survivors;
  let filterUsed = false;
  let calls = 0;
  let usage = NO_USAGE;
  const verdicts: StoredVerdict[] = [];

  const survivingChars = survivors.reduce((sum, p) => sum + p.text.length, 0);
  const skipFilter =
    settings.filterStage === 'never' || (settings.filterStage === 'auto' && survivingChars <= settings.autoSkipFilterMaxChars);

  if (skipFilter) {
    reporter.event(
      'info',
      settings.filterStage === 'never'
        ? 'LLM filter disabled by configuration — the writer model reads the posts directly.'
        : `Corpus is small (${survivingChars.toLocaleString('en-US')} chars) — skipping the filter model, the writer reads the posts directly.`,
      { chars: survivingChars, skipped: true },
    );
  } else {
    reporter.filterStarted();
    const inputs: FilterInput[] = survivors.slice(0, FILTER_INPUT_CAP).map((p) => ({
      key: postKey(p),
      channel: p.channelTitle ?? p.channelTgId,
      text: p.text,
      views: p.views,
      signal: p.jev?.signal ?? 0,
      relevance: p.jev?.relevance ?? 0,
    }));
    const outcome = await ports.filter(inputs, { onBatch: reporter.onBatch, onBatchError: reporter.onBatchError });
    filterUsed = true;
    calls = outcome.calls;
    usage = outcome.usage;

    const kept: PostRecord[] = [];
    for (const post of survivors) {
      const verdict = outcome.verdicts.get(postKey(post));
      if (!verdict) continue;
      verdicts.push({ channelTgId: post.channelTgId, msgId: post.msgId, verdict });
      if (verdict.keep) kept.push({ ...post, llm: verdict });
    }
    if (kept.length === 0) {
      reporter.event('warn', 'The filter model kept nothing — falling back to the Jev-approved posts.');
    } else {
      corpus = kept;
      kept.sort((a, b) => (b.llm?.importance ?? 0) - (a.llm?.importance ?? 0) || rank(b) - rank(a));
    }
  }

  const selection: WriterPost[] = [];
  let budget = settings.writerMaxInputChars;
  for (const post of corpus) {
    if (selection.length >= settings.maxItemsForWriter) break;
    const text = truncate(post.text, settings.writerPostChars);
    const cost = text.length + (post.llm?.gist?.length ?? 0) + POST_OVERHEAD_CHARS;
    if (budget - cost < 0 && selection.length > 0) break;
    budget -= cost;
    const derived = 1 + Math.round(4 * rank(post));
    selection.push({
      key: postKey(post),
      channel: post.channelTitle ?? post.channelTgId,
      username: post.channelUsername ?? null,
      date: post.date,
      views: post.views,
      importance: post.llm?.importance ?? derived,
      gist: post.llm?.gist ?? truncate(post.text.replace(/\s+/g, ' '), MECHANICAL_GIST_CHARS),
      text,
    });
  }

  return {
    corpus,
    selection,
    channels: channels
      .filter((c) => c.status !== 'queued' && c.status !== 'failed')
      .map((c) => ({ title: c.title, username: c.username, participants: c.participants })),
    filterUsed,
    calls,
    usage,
    verdicts,
  };
}
