import { z } from 'zod';
import { modelOf } from '../models/roles.js';
import { effectiveEffort } from '../appSettings.js';
import { getConfig } from '../config.js';
import { type Usage } from '../llm.js';
import { UnusableAnswer } from '../structuredChat.js';
import { chatJsonWithWriterLimit } from '../writerLimit.js';
import { instructionSentenceFor, type LanguageCode } from '../../shared/languages.js';
import type { DigestDoc, ReasoningEffort } from '../../shared/types.js';

/**
 * The proofreading pass: a cheap model call after the writer that may fix only spelling,
 * grammar and glued words. The digest goes in as JSON and the same JSON comes back; only
 * string values are taken back, matched by path, and each one passes a deterministic guard.
 */

/** Keys whose values are structure or references, never prose: always kept as written. */
const KEPT_KEYS = new Set(['id', 'postId', 'type']);

/** A proofread string may differ from its original by at most this share of the original's length. */
const MAX_LENGTH_CHANGE = 0.15;

/** The fact patterns the guard compares; the writer A/B metrics read numbers, handles and links the same way. */
export const NUMBER = /\p{Nd}+(?:[.,:]\p{Nd}+)*/gu;
export const HANDLE = /@[\p{L}\p{N}_]+/gu;
export const LINK = /(?:https?:\/\/|www\.|t\.me\/)[^\s)>\]]+/giu;

function facts(text: string): string {
  const links = (text.match(LINK) ?? []).map((l) => l.replace(/[.,;:!?]+$/, ''));
  const rest = text.replace(LINK, ' ');
  const numbers = rest.match(NUMBER) ?? [];
  const handles = rest.match(HANDLE) ?? [];
  return JSON.stringify([numbers, handles, links]);
}

/** The proofread string when it is safe to take, otherwise the original. */
function guard(original: string, proofread: string): string {
  if (proofread === original) return original;
  if (original.length === 0) return original;
  if (Math.abs(proofread.length - original.length) / original.length > MAX_LENGTH_CHANGE) return original;
  if (facts(proofread) !== facts(original)) return original;
  return proofread;
}

/** A quote that was checked against its post (#118); it says where its words lie there. */
const isChecked = (v: Record<string, unknown>): boolean => v.type === 'quote' && v.start !== undefined;

/** The keys of a checked quote that the proofreader isn't shown. */
const CHECKED_KEYS = new Set(['original', 'language', 'start', 'end']);

/**
 * The digest as the proofreader gets it: a checked quote as its text and post id alone. What it
 * answers for the post's own words is dropped by `merge` below, whatever it says.
 */
function shown(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shown);
  if (!value || typeof value !== 'object') return value;
  const entries = Object.entries(value).filter(([k]) => !(isChecked(value as Record<string, unknown>) && CHECKED_KEYS.has(k)));
  return Object.fromEntries(entries.map(([k, v]) => [k, shown(v)]));
}

function merge(original: unknown, proofread: unknown, key?: string): unknown {
  if (typeof original === 'string') {
    if (key !== undefined && KEPT_KEYS.has(key)) return original;
    return typeof proofread === 'string' ? guard(original, proofread) : original;
  }
  if (Array.isArray(original)) {
    // A model that dropped or added an item leaves no safe pairing by position: keep the whole array.
    if (!Array.isArray(proofread) || proofread.length !== original.length) return original;
    const returned = proofread;
    return original.map((item, i) => merge(item, returned[i]));
  }
  if (original && typeof original === 'object') {
    const returned = proofread && typeof proofread === 'object' && !Array.isArray(proofread) ? (proofread as Record<string, unknown>) : {};
    const block = original as Record<string, unknown>;
    // Of a checked quote only a translation is the proofreader's to correct.
    if (isChecked(block)) return block.original === undefined ? block : { ...block, text: merge(block.text, returned.text, 'text') };
    return Object.fromEntries(Object.entries(block).map(([k, v]) => [k, merge(v, returned[k], k)]));
  }
  return original;
}

/** The original document with each string replaced by its proofread version when the guard allows it. */
export function applyProofread(original: DigestDoc, proofread: unknown): DigestDoc {
  return merge(original, proofread) as DigestDoc;
}

export function proofreadSystemPrompt(language: LanguageCode | string): string {
  return [
    'You are a proofreader. You receive a digest as JSON.',
    'Fix only spelling, grammar and words that are glued together. Change nothing else: no rewording, no added or removed content, no change to any number, link, @handle or post id.',
    'Return the same JSON with the same keys and structure, JSON only.',
    instructionSentenceFor(language),
  ].join('\n');
}

/**
 * Proofreading needs no long thought: at a project's medium effort a small model spent 48,000 tokens
 * on it, half of a digest's nine minutes, and with low it took 19 seconds. So a higher effort is low
 * here; a lower one stays, and so does sending none.
 */
function proofreadEffort(own: ReasoningEffort | null | undefined): ReasoningEffort | null | undefined {
  const sent = effectiveEffort(own);
  return sent === 'medium' || sent === 'high' ? 'low' : own;
}

export interface ProofreadOutcome {
  doc: DigestDoc;
  usage: Usage;
  model: string;
}

/** Throws when the call fails or its answer is not JSON; the caller keeps the original document. */
export async function proofreadDigest(
  doc: DigestDoc,
  opts: { language: LanguageCode | string; model?: string; reasoningEffort?: ReasoningEffort | null; maxTokens?: number; modelMaxOutput?: number },
): Promise<ProofreadOutcome> {
  const cfg = getConfig();
  const res = await chatJsonWithWriterLimit(
    {
      model: opts.model ?? modelOf('proofreader', cfg),
      system: proofreadSystemPrompt(opts.language),
      user: JSON.stringify(shown(doc)),
      temperature: 0,
      reasoningEffort: proofreadEffort(opts.reasoningEffort),
      ...(opts.modelMaxOutput ? { modelMaxOutput: opts.modelMaxOutput } : {}),
    },
    z.object({}).passthrough(),
    { who: "The proofreading model's", maxTokens: opts.maxTokens },
  );
  if (!res.ok) {
    throw new UnusableAnswer(
      `The proofreading model did not return a JSON document (${res.kind === 'unparseable' ? res.message : 'not an object'}).`,
      res.usage,
    );
  }
  return { doc: applyProofread(doc, res.data), usage: res.usage, model: res.model };
}
