import { getConfig } from '../config.js';
import { decide, zeroUsage, addUsage, type Usage } from '../llm.js';
import { clamp, mapPool, truncate } from '../util.js';
import type { JevVerdict, ProjectBrief } from '../../shared/types.js';
import { briefFilterRules } from '../../shared/brief.js';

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

/** The brief fields the stages route between themselves (ADR 0002); each consumer builds its own input from them. */
export interface BriefFields {
  topicStatement: string;
  /** Ranked, most important first; empty when the brief has none. */
  coverage: string[];
  sections: string[];
  filterRules: string[];
  sourceNote: string;
}

const clean = (items: string[] | undefined): string[] => (items ?? []).map((s) => s.trim()).filter(Boolean);

/** The project's brief fields. Filter rules fall back to the legacy exclusions; nothing is rewritten. */
export function topicForProject(project: {
  name: string;
  brief: Pick<ProjectBrief, 'description' | 'topicStatement' | 'coverage' | 'sections' | 'filterRules' | 'exclusions' | 'sourceNote'>;
}): BriefFields {
  const b = project.brief;
  return {
    topicStatement:
      b.topicStatement?.trim() || b.description?.trim() || `Posts from the Telegram bubble "${project.name}"`,
    coverage: clean(b.coverage),
    sections: clean(b.sections),
    filterRules: (briefFilterRules(b)).filter(Boolean),
    sourceNote: b.sourceNote?.trim() ?? '',
  };
}

/** The coverage line, `Covers: a; b`, in rank order. Empty when there is none. */
export function coverageLine(fields: Pick<BriefFields, 'coverage'>): string {
  return fields.coverage.length ? `Covers: ${fields.coverage.join('; ')}` : '';
}

export function filterRulesText(fields: Pick<BriefFields, 'filterRules'>): string {
  return fields.filterRules.join('; ');
}

export interface JevOutcome {
  verdicts: Map<string, JevVerdict>;
  usage: Usage;
  calls: number;
  failures: number;
}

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

const DROP_KINDS = new Set(['promotion', 'off_topic']);

/** Split posts into requests that respect both the post count and the text budget. */
export function buildBatches(posts: JevInput[]): JevInput[][] {
  const cfg = getConfig().jev;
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

export interface JevRequest {
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
  /** question-name prefix -> post key */
  index: Map<string, string>;
  /** post key -> id used inside the state ("p3") */
  ids: Map<string, string>;
}

export function buildRequest(batch: JevInput[], topic: Pick<BriefFields, 'topicStatement' | 'coverage' | 'filterRules'>): JevRequest {
  const cfg = getConfig().jev;
  const index = new Map<string, string>();
  const ids = new Map<string, string>();
  const items = batch.map((post, i) => {
    const id = `p${i}`;
    ids.set(post.key, id);
    index.set(id, post.key);
    return { id, channel: post.channel, text: truncate(post.text, cfg.maxCharsPerPost) };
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

  const state = {
    digest_topic: [topic.topicStatement, coverageLine(topic)].filter(Boolean).join(' '),
    excluded_from_digest: filterRulesText(topic) || 'nothing in particular',
    posts: items,
  };

  return { state, questions, index, ids };
}

/** Turn Jev's typed answers into keep/drop verdicts with reasons. */
export function parseAnswers(answers: Record<string, any>, req: JevRequest): Map<string, JevVerdict> {
  const cfg = getConfig().jev;
  const out = new Map<string, JevVerdict>();
  const maxScore = SIGNAL_LEVELS.length - 1;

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

    let keep = relevance >= cfg.relevanceThreshold && signal >= cfg.minSignal;
    let reason: string | null = null;
    if (!keep) {
      reason = relevance < cfg.relevanceThreshold ? 'jev_off_topic' : 'jev_low_signal';
    } else if (kind && DROP_KINDS.has(kind)) {
      keep = false;
      reason = `jev_${kind}`;
    }
    out.set(key, { relevance, signal, kind, keep, reason });
  }
  return out;
}

export interface ClassifyOptions {
  onBatch?: (info: { batch: number; total: number; posts: number }) => void;
  onBatchError?: (info: { batch: number; total: number; error: string }) => void;
}

/**
 * Classify every post with Jev. A failed batch is not fatal: its posts are marked as
 * undecided and dropped, and the rest of the run continues.
 */
export async function classifyWithJev(posts: JevInput[], topic: Pick<BriefFields, 'topicStatement' | 'coverage' | 'filterRules'>, opts: ClassifyOptions = {}): Promise<JevOutcome> {
  const cfg = getConfig();
  const verdicts = new Map<string, JevVerdict>();
  if (!cfg.jev.enabled || posts.length === 0) {
    for (const p of posts) {
      verdicts.set(p.key, { relevance: 1, signal: 1, kind: null, keep: true, reason: null });
    }
    return { verdicts, usage: zeroUsage, calls: 0, failures: 0 };
  }

  const batches = buildBatches(posts);
  let usage = zeroUsage;
  let calls = 0;
  let failures = 0;

  await mapPool(batches, Math.max(1, cfg.llm.maxConcurrency), async (batch, i) => {
    const req = buildRequest(batch, topic);
    try {
      const res = await decide({ model: cfg.jev.model, state: req.state, questions: req.questions });
      calls++;
      usage = addUsage(usage, res.usage);
      for (const [key, verdict] of parseAnswers(res.answers, req)) verdicts.set(key, verdict);
      opts.onBatch?.({ batch: i + 1, total: batches.length, posts: batch.length });
    } catch (err) {
      failures++;
      for (const post of batch) {
        verdicts.set(post.key, { relevance: 0, signal: 0, kind: null, keep: false, reason: 'jev_error' });
      }
      opts.onBatchError?.({ batch: i + 1, total: batches.length, error: (err as Error).message });
    }
  });

  return { verdicts, usage, calls, failures };
}
