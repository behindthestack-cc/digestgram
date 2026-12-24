import { z } from 'zod';
import { OLD_SETTINGS } from './settings.js';
import { getConfig } from '../../../src/server/config.js';
import { addUsage, paidUsage, zeroUsage, type Usage } from '../../../src/server/usage.js';
import { chatJson, parseJsonReply, type ParseResult } from '../../../src/server/structuredChat.js';
import { chunk, mapPool, truncate } from '../../../src/server/util.js';
import type { LlmVerdict } from '../../../src/shared/types.js';
import { filterRulesText, rankedCoverageLine, type FilterBrief } from '../../../src/server/pipeline/brief.js';

/**
 * FROZEN at v0.5.0 for the digest A/B script (scripts/digest-ab.ts); never edit it.
 *
 * Stage 3: a cheap chat model turns the Jev survivors into editor's notes — keep/drop,
 * a one-line gist, a topic tag and an importance score. This is the last gate before the
 * expensive writer model sees anything.
 */

import type { FilterInput } from '../../../src/server/pipeline/oldSelection.js';
export type { FilterInput };

export interface FilterOutcome {
  verdicts: Map<string, LlmVerdict>;
  usage: Usage;
  calls: number;
  failures: number;
}

/** The chars of a post that the filter model reads. */
export const FILTER_POST_CHARS = 900;
export const FILTER_TEMPERATURE = 0.1;

/**
 * The filter model is small and sloppy about types: it answers `importance: 0`, `0.5`,
 * `"high"` or `"false"`. Rejecting the whole batch over that threw away 20 good posts in a
 * live run, so every field is coerced into range instead.
 */
const IdSchema = z.union([z.string(), z.number()]).transform((v) => String(v));

const KeepSchema = z
  .union([z.boolean(), z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (typeof v === 'string') return !/^(false|no|0|drop|discard)$/i.test(v.trim());
    return true;
  });

const ImportanceSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    const n = typeof v === 'string' ? Number.parseFloat(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n)) return 3;
    return Math.min(5, Math.max(1, Math.round(n)));
  });

const ItemSchema = z.object({
  id: IdSchema,
  keep: KeepSchema,
  gist: z.coerce.string().default(''),
  topic: z.coerce.string().default(''),
  importance: ImportanceSchema,
});

const ResponseSchema = z.union([z.object({ items: z.array(ItemSchema) }), z.array(ItemSchema)]);

function formatIssues(issues: { path: PropertyKey[]; message: string }[]): string {
  return issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
}

function itemsOrThrow(result: ParseResult<z.infer<typeof ResponseSchema>>): z.infer<typeof ItemSchema>[] {
  if (!result.ok) throw new Error(result.kind === 'schema' ? formatIssues(result.issues) : result.message);
  return 'items' in result.data ? result.data.items : result.data;
}

export function parseFilterResponse(text: string): z.infer<typeof ItemSchema>[] {
  return itemsOrThrow(parseJsonReply(text, ResponseSchema));
}

function systemPrompt(): string {
  return [
    'You are the filtering editor of a news digest built from Telegram channels.',
    'You receive posts that already passed cheaper filters. Your job is to decide which ones deserve a place in the digest and to write a factual one-sentence gist for each.',
    'Rules:',
    '- Drop posts that add nothing: reposts without commentary, banter, self-promotion, vague teasers, duplicated news already covered by a better post in the same batch.',
    '- Keep posts with concrete facts, numbers, decisions, releases, conflicts, or substantive analysis.',
    '- A gist must state what happened, in one sentence, without hype and without inventing anything not present in the post.',
    '- `topic` is a short tag of 1-3 words.',
    '- `importance` is 1 (trivial) to 5 (must lead the digest).',
    'Answer with JSON only: {"items":[{"id":"p0","keep":true,"gist":"...","topic":"...","importance":4}]}',
  ].join('\n');
}

/** What the filter model sees of the brief: the topic statement, the ranked coverage and the filter rules. */

function userPrompt(batch: FilterInput[], ids: Map<string, string>, brief: FilterBrief): string {
  const posts = batch.map((p) => ({
    id: ids.get(p.key),
    channel: p.channel,
    views: p.views,
    text: truncate(p.text, FILTER_POST_CHARS),
  }));
  return [
    `Digest topic: ${brief.topicStatement}`,
    rankedCoverageLine(brief),
    filterRulesText(brief) ? `Exclude: ${filterRulesText(brief)}` : '',
    '',
    'Posts:',
    JSON.stringify(posts, null, 1),
    '',
    'Return one item per post id, in the same order.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function filterWithLlm(
  posts: FilterInput[],
  brief: FilterBrief,
  opts: {
    onBatch?: (info: { batch: number; total: number; kept: number }) => void;
    onBatchError?: (info: { batch: number; total: number; error: string }) => void;
    reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high' | null;
  } = {},
): Promise<FilterOutcome> {
  const cfg = getConfig();
  const verdicts = new Map<string, LlmVerdict>();
  let usage = zeroUsage;
  let calls = 0;
  let failures = 0;
  if (posts.length === 0) return { verdicts, usage, calls, failures };

  const batches = chunk(posts, OLD_SETTINGS.filterBatchPosts);

  await mapPool(batches, Math.max(1, cfg.llm.maxConcurrency), async (batch, i) => {
    const ids = new Map<string, string>();
    batch.forEach((p, idx) => ids.set(p.key, `p${idx}`));
    try {
      const res = await chatJson({
        model: cfg.llm.filterModel,
        system: systemPrompt(),
        user: userPrompt(batch, ids, brief),
        temperature: FILTER_TEMPERATURE,
        reasoningEffort: opts.reasoningEffort,
      }, ResponseSchema);
      calls++;
      usage = addUsage(usage, res.usage);
      const items = itemsOrThrow(res);
      const byId = new Map(items.map((item) => [item.id, item]));
      let kept = 0;
      for (const post of batch) {
        const item = byId.get(ids.get(post.key) ?? '');
        if (item) {
          if (item.keep) kept++;
          verdicts.set(post.key, {
            keep: item.keep,
            gist: item.gist.trim() || truncate(post.text.replace(/\s+/g, ' '), 160),
            topic: item.topic.trim(),
            importance: item.importance,
          });
        } else {
          // Fail open: an unmentioned post keeps its place and gets a mechanical gist.
          kept++;
          verdicts.set(post.key, {
            keep: true,
            gist: truncate(post.text.replace(/\s+/g, ' '), 160),
            topic: '',
            importance: 3,
          });
        }
      }
      opts.onBatch?.({ batch: i + 1, total: batches.length, kept });
    } catch (err) {
      failures++;
      const paid = paidUsage(err);
      if (paid) {
        calls++;
        usage = addUsage(usage, paid);
      }
      // Fail open on a whole failed batch: Jev already vetted these posts.
      for (const post of batch) {
        verdicts.set(post.key, {
          keep: true,
          gist: truncate(post.text.replace(/\s+/g, ' '), 160),
          topic: '',
          importance: 3,
        });
      }
      opts.onBatchError?.({ batch: i + 1, total: batches.length, error: (err as Error).message });
    }
  });

  return { verdicts, usage, calls, failures };
}
