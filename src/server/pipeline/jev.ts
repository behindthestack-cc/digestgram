import { getConfig, type AppConfig } from '../config.js';
import { decide, zeroUsage, addUsage, LlmError, type Usage } from '../llm.js';
import { clamp, mapPool, truncate } from '../util.js';
import type { JevAnswer, JevJudgement, JevVerdict } from '../../shared/types.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import { coverageLine, filterRulesText, type FilterBrief } from './brief.js';

/**
 * Stage 2: the Jev decision model (TypeSafe "System One"), reached through OpenRouter's
 * alpha decisions endpoint. Jev answers typed questions with calibrated probabilities and
 * no free text, so a single request can gate dozens of posts at once — one question per
 * post per dimension, all answered in parallel against the same state.
 */

export interface JevInput {
  key: string;
  channel: string;
  text: string;
}

export interface JevOutcome {
  verdicts: Map<string, JevVerdict>;
  usage: Usage;
  calls: number;
  failures: number;
}

/**
 * The number of the wording of Jev's questions: what a request says apart from topic, posts and
 * limits. Raise it with every change of that wording (tests/jevWording.test.ts notices one).
 */
export const JEV_WORDING = 1;

const SIGNAL_LEVELS = [
  'No signal: filler, banter, or an empty announcement.',
  'Weak: a passing mention or a minor update.',
  'Notable: a concrete development worth a line in a digest.',
  'Key signal: a major development or insight that should lead the digest.',
];

const KIND_CRITERIA: Record<string, string> = {
  news: 'Reports a concrete event, release, decision or figure.',
  analysis: 'Explains, interprets or argues about a development.',
  opinion: 'A personal view or commentary without new facts.',
  announcement: 'A channel announcement about itself, its events or its logistics.',
  promotion: 'Advertising, selling, sponsoring, a giveaway or recruiting.',
  off_topic: 'Unrelated to `digest_topic`.',
  other: 'Anything else.',
};

/** The kinds of post the walk drops, and a selection too. */
export const DROPPED_KINDS: readonly string[] = ['promotion', 'off_topic'];

/** What decides whether an answer of Jev keeps a post. The walk and a selection each have their own. */
export interface JevLimits {
  relevanceThreshold: number;
  minSignal: number;
  dropKinds: readonly string[];
}

/** Everything about Jev that decides what a request holds and how its answers are read. */
export type JevSettings = Pick<
  AppConfig['jev'],
  | 'enabled' | 'model' | 'relevanceThreshold' | 'minSignal'
  | 'maxPostsPerRequest' | 'maxCharsPerRequest' | 'maxCharsPerPost' | 'askKind'
>;

export function jevSettings(config: AppConfig): JevSettings {
  const { enabled, model, relevanceThreshold, minSignal, maxPostsPerRequest, maxCharsPerRequest, maxCharsPerPost, askKind } = config.jev;
  return { enabled, model, relevanceThreshold, minSignal, maxPostsPerRequest, maxCharsPerRequest, maxCharsPerPost, askKind };
}

/** Split posts into requests that respect both the post count and the text budget. */
export function buildBatches(posts: JevInput[], cfg: JevSettings = jevSettings(getConfig())): JevInput[][] {
  const batches: JevInput[][] = [];
  let current: JevInput[] = [];
  let chars = 0;
  for (const post of posts) {
    const size = Math.min(post.text.length, cfg.maxCharsPerPost);
    if (current.length > 0 && (current.length >= cfg.maxPostsPerRequest || chars + size > cfg.maxCharsPerRequest)) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(post);
    chars += size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/** What every request says about the criteria. */
export function topicState(brief: FilterBrief): { digest_topic: string; excluded_from_digest: string } {
  return {
    digest_topic: [brief.topicStatement, coverageLine(brief)].filter(Boolean).join(' '),
    excluded_from_digest: filterRulesText(brief) || 'nothing in particular',
  };
}

/** A post's text as a request holds it. */
export const sentText = (text: string, maxCharsPerPost: number): string => truncate(text, maxCharsPerPost);

export interface JevRequest {
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
  /** question-name prefix -> post key */
  index: Map<string, string>;
  /** post key -> id used inside the state ("p3") */
  ids: Map<string, string>;
}

export function buildRequest(batch: JevInput[], brief: FilterBrief, cfg: JevSettings = jevSettings(getConfig())): JevRequest {
  const index = new Map<string, string>();
  const ids = new Map<string, string>();
  const items = batch.map((post, i) => {
    const id = `p${i}`;
    ids.set(post.key, id);
    index.set(id, post.key);
    return { id, channel: post.channel, text: sentText(post.text, cfg.maxCharsPerPost) };
  });

  const questions: Record<string, unknown> = {};
  for (const item of items) {
    questions[`rel_${item.id}`] = {
      type: 'noul',
      instructions: `Does post ${item.id} in \`posts\` carry substantive information that belongs in a digest about \`digest_topic\`?`,
      criteria: {
        true: `The post reports, explains, analyses or documents something relevant to \`digest_topic\`.`,
        false: 'The post is chit-chat, filler, a joke, a promotion, or unrelated to `digest_topic`.',
      },
    };
    questions[`sig_${item.id}`] = {
      type: 'score',
      instructions: `How much signal does post ${item.id} in \`posts\` carry for a digest about \`digest_topic\`?`,
      criteria: SIGNAL_LEVELS,
    };
    if (cfg.askKind) {
      questions[`kind_${item.id}`] = {
        type: 'choice',
        instructions: `What kind of post is ${item.id} in \`posts\`?`,
        criteria: KIND_CRITERIA,
      };
    }
  }

  const state = { ...topicState(brief), posts: items };

  return { state, questions, index, ids };
}

/** Keep or drop a post on Jev's scores, with the first test it fails as the reason. */
export function applyThresholds(answer: JevAnswer, limits: JevLimits): JevJudgement {
  if (answer.relevance < limits.relevanceThreshold) return { keep: false, reason: 'jev_off_topic' };
  if (answer.signal < limits.minSignal) return { keep: false, reason: 'jev_low_signal' };
  if (answer.kind && limits.dropKinds.includes(answer.kind)) return { keep: false, reason: `jev_${answer.kind}` };
  return { keep: true, reason: null };
}

/**
 * The same stored answer judged by other limits, without a request. A post without an answer has
 * nothing to judge and stays as it is. Only for posts that Jev was asked about: with Jev off,
 * every post is kept unasked.
 */
export function judgeAgain(verdict: JevVerdict, limits: JevLimits): JevVerdict {
  if (isWithoutAnswer(verdict.reason)) return verdict;
  return { ...verdict, ...applyThresholds(verdict, limits) };
}

/** Turn Jev's typed answers into keep/drop verdicts with reasons. */
export function parseAnswers(
  answers: Record<string, any>,
  req: JevRequest,
  cfg: JevSettings = jevSettings(getConfig()),
): Map<string, JevVerdict> {
  const out = new Map<string, JevVerdict>();
  const maxScore = SIGNAL_LEVELS.length - 1;
  const limits: JevLimits = { relevanceThreshold: cfg.relevanceThreshold, minSignal: cfg.minSignal, dropKinds: DROPPED_KINDS };

  for (const [id, key] of req.index) {
    const rel = answers[`rel_${id}`];
    const sig = answers[`sig_${id}`];
    const kindAns = answers[`kind_${id}`];

    if (!rel || rel.type === 'refusal' || typeof rel.noul !== 'number') {
      out.set(key, { relevance: 0, signal: 0, kind: null, keep: false, reason: 'jev_refusal' });
      continue;
    }
    const relevance = clamp(rel.noul, 0, 1);
    const signal = typeof sig?.score === 'number' ? clamp(sig.score / maxScore, 0, 1) : 0;
    const kind = typeof kindAns?.choice === 'string' ? kindAns.choice : null;

    const answer = { relevance, signal, kind };
    out.set(key, { ...answer, ...applyThresholds(answer, limits) });
  }
  return out;
}

export interface ClassifyOptions {
  /** Called as each batch's answers come, with them and what they cost, so that a job can store them at once. */
  onBatch?: (info: { batch: number; total: number; posts: number; verdicts: Map<string, JevVerdict>; usage: Usage }) => void;
  /** `error` says why in words of the app, never in those of the endpoint. */
  onBatchError?: (info: { batch: number; total: number; error: string; verdicts: Map<string, JevVerdict> }) => void;
  /** Looked at before each batch; when true no further batch is asked, and its posts get no verdict. */
  stopped?: () => boolean;
}

/** Why a request failed, in words of the app: what the endpoint sends back may hold the key or posts. */
function failureWords(err: unknown): string {
  if (!(err instanceof LlmError)) return 'OpenRouter couldn’t be reached or took too long';
  const { status } = err;
  if (status === undefined) return 'no usable answer came from OpenRouter';
  if (status === 401 || status === 403) return 'OpenRouter refused the key';
  if (status === 402) return 'the OpenRouter account has no credit';
  if (status === 429) return 'OpenRouter says there are too many requests';
  if (status >= 500) return 'OpenRouter or the model had a problem';
  return `OpenRouter refused the request (status ${status})`;
}

/**
 * Classify every post with Jev. A failed batch is not fatal: its posts are marked as
 * without an answer and not kept, and the rest of the run continues.
 */
export async function classifyWithJev(
  posts: JevInput[],
  brief: FilterBrief,
  opts: ClassifyOptions = {},
  settings: JevSettings = jevSettings(getConfig()),
): Promise<JevOutcome> {
  const verdicts = new Map<string, JevVerdict>();
  if (!settings.enabled || posts.length === 0) {
    for (const p of posts) {
      verdicts.set(p.key, { relevance: 1, signal: 1, kind: null, keep: true, reason: null });
    }
    return { verdicts, usage: zeroUsage, calls: 0, failures: 0 };
  }

  const batches = buildBatches(posts, settings);
  let usage = zeroUsage;
  let calls = 0;
  let failures = 0;

  await mapPool(batches, Math.max(1, getConfig().llm.maxConcurrency), async (batch, i) => {
    if (opts.stopped?.()) return;
    const req = buildRequest(batch, brief, settings);
    let answered: Map<string, JevVerdict>;
    let spent: Usage;
    try {
      const res = await decide({ model: settings.model, state: req.state, questions: req.questions });
      calls++;
      usage = addUsage(usage, res.usage);
      spent = res.usage;
      answered = parseAnswers(res.answers, req, settings);
    } catch (err) {
      failures++;
      const failed = new Map<string, JevVerdict>(
        batch.map((post) => [post.key, { relevance: 0, signal: 0, kind: null, keep: false, reason: 'jev_error' }]),
      );
      for (const [key, verdict] of failed) verdicts.set(key, verdict);
      opts.onBatchError?.({ batch: i + 1, total: batches.length, error: failureWords(err), verdicts: failed });
      return;
    }
    for (const [key, verdict] of answered) verdicts.set(key, verdict);
    opts.onBatch?.({ batch: i + 1, total: batches.length, posts: batch.length, verdicts: answered, usage: spent });
  });

  return { verdicts, usage, calls, failures };
}
