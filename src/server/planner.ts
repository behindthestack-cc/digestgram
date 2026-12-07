import { z } from 'zod';
import { plannerEffort } from './appSettings.js';
import { getConfig } from './config.js';
import { chatJson } from './structuredChat.js';
import { truncate } from './util.js';
import * as tg from './telegram.js';
import type { ChannelCandidate, QuestionnaireQuestion } from '../shared/types.js';

/**
 * The planner runs before any crawling: it interviews the user about the bubble, turns the
 * answers into an explicit search/topic statement, and proposes seed channels by searching
 * Telegram with keywords and letting the model rank what came back.
 */

const QuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  why: z.string().default(''),
  kind: z.enum(['text', 'choice', 'multi']).default('text'),
  options: z.array(z.string()).optional(),
  placeholder: z.string().optional(),
});

const QuestionnaireSchema = z.object({
  questions: z.array(QuestionSchema).min(1).max(8),
  keywords: z.array(z.string()).default([]),
  topicDraft: z.string().default(''),
});

const BriefSchema = z.object({
  topicStatement: z.string().min(1),
  exclusions: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
});

const RankingSchema = z.object({
  picks: z
    .array(
      z.object({
        username: z.string(),
        recommended: z.coerce.boolean().default(false),
        reason: z.coerce.string().default(''),
      }),
    )
    .default([]),
});

export interface QuestionnaireResult {
  questions: QuestionnaireQuestion[];
  keywords: string[];
  topicDraft: string;
  model: string | null;
  fallback: boolean;
}

/** Used when no model is reachable, so the wizard still works. */
function fallbackQuestionnaire(description: string): QuestionnaireResult {
  const words = description
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 8);
  return {
    fallback: true,
    model: null,
    keywords: [...new Set(words)].slice(0, 6),
    topicDraft: description.slice(0, 200),
    questions: [
      {
        id: 'scope',
        question: 'What exactly should the digest cover, and what should it ignore?',
        why: 'Sets the topic statement the classifier and the writer are held to.',
        kind: 'text',
        placeholder: 'e.g. product launches and funding rounds; ignore hiring posts and memes',
      },
      {
        id: 'language',
        question: 'Which languages do the channels post in?',
        why: 'The prefilter can drop posts outside an allow-list.',
        kind: 'multi',
        options: ['English', 'Russian', 'German', 'Ukrainian', 'Other'],
      },
      {
        id: 'depth',
        question: 'How far from the seeds should the walk go?',
        why: 'Depth 1 adds each seed’s similar channels; depth 2 adds one more hop.',
        kind: 'choice',
        options: ['Seeds only', 'One hop', 'Two hops'],
      },
      {
        id: 'cadence',
        question: 'How often will you run this digest, and over what window?',
        why: 'Determines the lookback period.',
        kind: 'choice',
        options: ['Daily (last 24h)', 'Weekly (last 7 days)', 'Ad hoc (last 3 days)'],
      },
    ],
  };
}

export async function generateQuestionnaire(description: string): Promise<QuestionnaireResult> {
  const cfg = getConfig();
  try {
    const res = await chatJson({
      model: cfg.llm.plannerModel,
      // The questionnaire decides what the whole digest is held to, so it thinks harder than
      // the pipeline stages do (llm.plannerReasoningEffort, "high" by default).
      reasoningEffort: plannerEffort(),
      system: [
        'You help someone set up a digest of a Telegram "bubble" — a cluster of channels with overlapping audiences.',
        'Given a short description of the bubble, ask the 4-6 questions that most change what the digest should contain.',
        'Ask about scope, exclusions, languages, geography, time window, and what counts as signal. Never ask for the seeds themselves — a search tool handles that.',
        'Also propose 4-8 short search keywords (1-3 words each, in the language the channels use) that would surface such channels in Telegram search.',
        'Answer with JSON only:',
        '{"questions":[{"id":"scope","question":"...","why":"one short sentence","kind":"text|choice|multi","options":["only for choice/multi"],"placeholder":"only for text"}],"keywords":["..."],"topicDraft":"one sentence restating the bubble"}',
      ].join('\n'),
      user: `Bubble description: ${description}`,
      temperature: 0.3,
    }, QuestionnaireSchema);
    if (!res.ok) {
      if (res.kind === 'schema') return fallbackQuestionnaire(description);
      throw new Error(res.message);
    }
    return {
      questions: res.data.questions,
      keywords: res.data.keywords.slice(0, 10),
      topicDraft: res.data.topicDraft,
      model: res.model,
      fallback: false,
    };
  } catch (err) {
    console.warn('[planner] questionnaire fell back:', (err as Error).message);
    return fallbackQuestionnaire(description);
  }
}

export interface BriefInput {
  description: string;
  answers: { question: string; answer: string }[];
  keywords: string[];
}

export interface BriefResult {
  topicStatement: string;
  exclusions: string[];
  keywords: string[];
  model: string | null;
  fallback: boolean;
}

export async function buildBrief(input: BriefInput): Promise<BriefResult> {
  const cfg = getConfig();
  try {
    const res = await chatJson({
      model: cfg.llm.plannerModel,
      reasoningEffort: plannerEffort(),
      system: [
        'You turn a user interview into a precise brief for a Telegram bubble digest.',
        'Produce a topic statement of 1-2 sentences that the classifier and the writer will be held to, a list of explicit exclusions, and 4-8 search keywords (1-3 words, in the language the channels post in).',
        'Answer with JSON only: {"topicStatement":"...","exclusions":["..."],"keywords":["..."]}',
      ].join('\n'),
      user: JSON.stringify(input, null, 1),
      temperature: 0.2,
    }, BriefSchema);
    if (!res.ok) throw new Error(res.kind === 'schema' ? 'invalid brief JSON' : res.message);
    return { ...res.data, keywords: res.data.keywords.slice(0, 10), model: res.model, fallback: false };
  } catch (err) {
    console.warn('[planner] brief fell back:', (err as Error).message);
    const answered = input.answers.map((a) => a.answer).filter(Boolean).join(' ');
    return {
      topicStatement: truncate([input.description, answered].filter(Boolean).join(' — '), 400),
      exclusions: [],
      keywords: input.keywords.slice(0, 8),
      model: null,
      fallback: true,
    };
  }
}

export interface SeedSuggestion {
  candidates: (ChannelCandidate & { recommended: boolean; reason: string })[];
  keywordsUsed: string[];
  model: string | null;
}

/**
 * Search Telegram with the brief's keywords, then let the model say which results look
 * like good entry points into the bubble.
 */

/** How many seeds "Suggest" should hand over: enough hubs to start from, not a whole list. */
export const SEED_TARGET_MIN = 4;
export const SEED_TARGET_MAX = 7;

/**
 * Keep the model's picks inside the 4-7 window. A model that recommends a single channel
 * (measured in a live run) gives a walk with almost no breadth, so unranked candidates are
 * topped up by size; channels the model explicitly rejected are never promoted.
 */
export function applySeedTargets(
  candidates: { username: string | null; participants: number | null; recommended: boolean; reason: string }[],
  reasons: Map<string, { recommended: boolean; reason: string }>,
): void {
  const recommended = candidates.filter((c) => c.recommended);
  for (const extra of recommended.slice(SEED_TARGET_MAX)) {
    extra.recommended = false;
    if (!extra.reason) extra.reason = 'Beyond the seven strongest entry points.';
  }
  if (recommended.length >= SEED_TARGET_MIN) return;

  const rejected = new Set(
    candidates
      .filter((c) => c.username && reasons.has(c.username.toLowerCase()) && !c.recommended)
      .map((c) => c.username!.toLowerCase()),
  );
  const unranked = candidates
    .filter((c) => !c.recommended && c.username && !rejected.has(c.username.toLowerCase()))
    .sort((a, b) => (b.participants ?? 0) - (a.participants ?? 0));

  for (const candidate of unranked) {
    if (candidates.filter((c) => c.recommended).length >= SEED_TARGET_MIN) break;
    candidate.recommended = true;
    candidate.reason = candidate.reason || 'One of the largest channels found for these keywords.';
  }
}

export async function suggestSeeds(input: {
  description: string;
  topicStatement: string;
  /** Ranked coverage; added to the ranking request only when there is some. */
  coverage?: string[];
  keywords: string[];
  limit?: number;
}): Promise<SeedSuggestion> {
  const cfg = getConfig();
  const keywords = [...new Set(input.keywords.map((k) => k.trim()).filter((k) => k.length >= 2))].slice(0, 6);
  const byId = new Map<string, tg.TgChannel>();
  for (const keyword of keywords) {
    try {
      for (const ch of await tg.searchChannels(keyword, 15)) {
        if (!byId.has(ch.tgId)) byId.set(ch.tgId, ch);
      }
    } catch (err) {
      console.warn(`[planner] search "${keyword}" failed:`, (err as Error).message);
    }
  }

  const limit = input.limit ?? 24;
  let candidates = [...byId.values()].slice(0, limit);

  // Channel descriptions make the ranking far better; cap the extra requests.
  const describeBudget = Math.min(candidates.length, 14);
  for (let i = 0; i < describeBudget; i++) {
    const ch = candidates[i] as tg.TgChannel;
    try {
      candidates[i] = await tg.describeChannel(ch);
    } catch {
      /* keep the candidate as-is */
    }
  }

  let model: string | null = null;
  const reasons = new Map<string, { recommended: boolean; reason: string }>();
  if (candidates.length > 0) {
    try {
      const res = await chatJson({
        model: cfg.llm.plannerModel,
        system: [
          'You choose entry-point channels for walking a Telegram bubble.',
          'Given a brief and a list of channels found by keyword search, mark the ones that look like genuine hubs of that bubble (large, on-topic, active) and explain each pick in one short sentence.',
          'Recommend between 4 and 7 channels: enough distinct hubs to start the walk from, never more than 7. If fewer than 4 candidates are on-topic, recommend only those. Mark every other channel you judge as recommended:false. Answer with JSON only:',
          '{"picks":[{"username":"channel_username","recommended":true,"reason":"..."}]}',
        ].join('\n'),
        user: JSON.stringify(
          {
            brief: input.topicStatement,
            description: input.description,
            ...(input.coverage?.length ? { coverage: input.coverage } : {}),
            channels: candidates.map((c) => ({
              username: c.username,
              title: c.title,
              subscribers: c.participants,
              about: c.about ? truncate(c.about, 300) : null,
            })),
          },
          null,
          1,
        ),
        temperature: 0.2,
      }, RankingSchema);
      model = res.model;
      if (!res.ok && res.kind === 'unparseable') throw new Error(res.message);
      if (res.ok) {
        for (const pick of res.data.picks) {
          reasons.set(pick.username.replace(/^@/, '').toLowerCase(), {
            recommended: pick.recommended,
            reason: pick.reason,
          });
        }
      }
    } catch (err) {
      console.warn('[planner] seed ranking fell back:', (err as Error).message);
    }
  }

  const out = candidates.map((c) => {
    const verdict = c.username ? reasons.get(c.username.toLowerCase()) : undefined;
    return {
      ...tg.toCandidate(c),
      recommended: verdict?.recommended ?? false,
      reason: verdict?.reason ?? '',
    };
  });

  applySeedTargets(out, reasons);

  out.sort((a, b) => Number(b.recommended) - Number(a.recommended) || (b.participants ?? 0) - (a.participants ?? 0));
  return { candidates: out, keywordsUsed: keywords, model };
}
