import { z } from 'zod';
import { plannerEffort } from './appSettings.js';
import { modelOf, onClaude } from './models/roles.js';
import { getConfig } from './config.js';
import { chatJson, repairFor, UnusableAnswer } from './structuredChat.js';
import { paidUsage, zeroUsage } from './usage.js';
import { truncate } from './util.js';
import * as tg from './telegram.js';
import { isSilent, lastPostOf, type LastPost } from '../shared/silentChannel.js';
import type { ChannelCandidate } from '../shared/types.js';
import { usableKeywords } from '../shared/seeds.js';
import type { LookupChannel, LookupResult } from '../shared/planner.js';
import { addSpent, type Spent } from '../shared/subscription.js';

/**
 * The planner's lookup (keywords, a fact sheet and the largest channels) and the seed
 * suggestions: it proposes seed channels by searching Telegram with keywords and letting the
 * model rank what came back. The interview is in interview.ts.
 */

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

// ------------------------------------------------------------------ lookup

const LookupSchema = z.object({
  keywords: z.array(z.string()).default([]),
  factSheet: z.string().default(''),
});

/** The lookup reads the largest channels it finds, until this many that aren't silent are read. */
export const LOOKUP_CHANNELS = 3;
/** It reads no more channels than this, however many are silent. */
const LOOKUP_MOST_READ = 6;
/** How many of a channel's newest posts are read, for the excerpts and the date of the last one. */
export const LOOKUP_POSTS = 10;
const EXCERPT_CHARS = 300;

function descriptionKeywords(description: string): string[] {
  const words = description
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);
  return [...new Set(words)].slice(0, 6);
}

/** Whether the lookup searches the web. The Claude subscription is asked without a search for now, and the user is told. */
function searches(wanted: boolean, warnings: string[]): boolean {
  if (wanted && onClaude()) warnings.push('The lookup ran without web search, which the Claude subscription doesn’t have here yet.');
  return wanted && !onClaude();
}

/**
 * What the planner finds out on its own before the first round: one planner call with web search
 * (keywords and a fact sheet), then the largest channels those keywords find on Telegram and
 * their latest posts, read without joining. Silent channels don't count towards the three (#59).
 */
export async function lookupBubble(description: string): Promise<LookupResult> {
  const cfg = getConfig();
  const warnings: string[] = [];
  let keywords: string[] = [];
  let factSheet = '';
  let sources: LookupResult['sources'] = [];
  let searchCount = 0;
  let spent: Spent = { costUsd: 0 };
  let model: string | null = null;

  const userPrompt = `Bubble description: ${description}`;
  const ask = async (webSearch: boolean) => {
    const res = await chatJson(
      {
        model: modelOf('planner', cfg),
        reasoningEffort: plannerEffort(),
        system: [
          'You look up a Telegram "bubble" (a cluster of channels with overlapping audiences) before the user is interviewed about it.',
          webSearch ? 'Search the web for what the bubble is about: who and what it covers, and the facts a newcomer would need.' : 'Use what you know about what the bubble is about.',
          'Answer with JSON only: {"keywords":["4-8 Telegram search terms, 1-3 words each, in the language the channels post in"],"factSheet":"a short fact sheet, at most 150 words, written in the language of the description"}',
        ].join('\n'),
        user: userPrompt,
        temperature: 0.3,
        ...(webSearch ? { webSearch: true } : {}),
      },
      LookupSchema,
      { repair: repairFor(userPrompt) },
    ).catch((err: unknown) => {
      spent = addSpent(spent, paidUsage(err) ?? zeroUsage);
      throw err;
    });
    spent = addSpent(spent, res.usage);
    searchCount += res.searchCount ?? 0;
    model = res.model;
    if (!res.ok) throw new UnusableAnswer(res.kind === 'schema' ? 'invalid lookup JSON' : res.message, res.usage);
    return res;
  };

  try {
    let res;
    if (searches(cfg.llm.plannerWebSearch, warnings)) {
      try {
        res = await ask(true);
        sources = res.citations ?? [];
      } catch (err) {
        // The model answered, just not usably: that is not a web search failure.
        if (err instanceof UnusableAnswer) throw err;
        console.warn('[planner] web search failed:', (err as Error).message);
        warnings.push(`Web search failed (${(err as Error).message}); the lookup went on without it.`);
        res = await ask(false);
      }
    } else {
      res = await ask(false);
    }
    keywords = res.data.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 10);
    factSheet = res.data.factSheet.trim();
  } catch (err) {
    console.warn('[planner] lookup fell back:', (err as Error).message);
    warnings.push(
      err instanceof UnusableAnswer
        ? `The planner model did not return usable JSON (${err.message}); keywords come from the description.`
        : `The planner model could not be reached (${(err as Error).message}); keywords come from the description.`,
    );
    keywords = descriptionKeywords(description);
  }

  const channels = await readChannels(keywords, warnings);
  return { keywords, factSheet, sources, channels, searchCount, ...spent, warnings, model };
}

/** True when Telegram is authorised; an unreachable client counts as not connected. */
export async function telegramConnected(): Promise<boolean> {
  try {
    return (await tg.status()).authorized;
  } catch {
    return false;
  }
}

async function readChannels(keywords: string[], warnings: string[]): Promise<LookupChannel[]> {
  if (!(await telegramConnected())) {
    warnings.push('Telegram is not connected, so no channels were looked up.');
    return [];
  }
  const byId = new Map<string, tg.TgChannel>();
  for (const keyword of keywords.slice(0, 6)) {
    try {
      for (const ch of await tg.searchChannels(keyword, 15)) if (!byId.has(ch.tgId)) byId.set(ch.tgId, ch);
    } catch (err) {
      console.warn(`[planner] lookup search "${keyword}" failed:`, (err as Error).message);
      warnings.push(`Telegram search for "${keyword}" failed.`);
    }
  }
  const largest = [...byId.values()]
    .filter((c) => c.username)
    .sort((a, b) => (b.participants ?? 0) - (a.participants ?? 0))
    .slice(0, LOOKUP_MOST_READ);
  const out: LookupChannel[] = [];
  const endUnix = Math.floor(Date.now() / 1000);
  const startUnix = endUnix - getConfig().crawl.lookbackHours * 3600;
  for (const ch of largest) {
    // One that isn't known counts too: it isn't silent.
    if (out.filter((c) => !c.silent).length >= LOOKUP_CHANNELS) break;
    let excerpts: string[] = [];
    let lastPost: LastPost = null;
    let about = ch.about;
    try {
      const posts = await tg.fetchPosts(ch, { limit: LOOKUP_POSTS, sinceUnix: 0 });
      excerpts = posts.map((p) => truncate(p.text, EXCERPT_CHARS)).filter(Boolean);
      lastPost = lastPostOf(posts);
    } catch (err) {
      console.warn(`[planner] lookup read of ${ch.username} failed:`, (err as Error).message);
      warnings.push(`Could not read the posts of @${ch.username}.`);
    }
    try {
      // The description makes the seed ranking far better; the seeds step reuses it as it is.
      about = (await tg.describeChannel(ch)).about;
    } catch {
      /* keep the channel without one */
    }
    out.push({ ...tg.toCandidate(ch), about, excerpts, lastPost, silent: isSilent(lastPost, startUnix, endUnix) });
  }
  return out;
}

/** A channel's last post as the ranking model reads it. It isn't told today's date, so the days are counted here. */
function lastPostText(lastPost: LastPost, nowUnix: number): string | null {
  if (lastPost === null) return null;
  if (lastPost === 'none') return 'no posts';
  const day = (unix: number) => Math.floor(unix / 86400);
  const ago = day(nowUnix) - day(lastPost);
  const date = new Date(lastPost * 1000).toISOString().slice(0, 10);
  return `${date}, ${ago <= 0 ? 'today' : ago === 1 ? '1 day ago' : `${ago} days ago`}`;
}

export interface SeedSuggestion {
  candidates: (ChannelCandidate & { recommended: boolean; reason: string; lastPost: LastPost; silent: boolean })[];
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
/** Only this many candidates are described and asked when they last posted: each costs requests. */
const SEED_DESCRIBED = 14;

/**
 * Keep the model's picks inside the 4-7 window. A model that recommends a single channel
 * (measured in a live run) gives a walk with almost no breadth, so unranked candidates are
 * topped up by size; channels the model explicitly rejected are never promoted. A silent channel,
 * and one beyond those described, is never recommended, so there can be fewer than four (#59).
 */
export function applySeedTargets(
  candidates: { username: string | null; participants: number | null; recommended: boolean; reason: string; silent?: boolean }[],
  reasons: Map<string, { recommended: boolean; reason: string }>,
): void {
  const eligible = candidates.slice(0, SEED_DESCRIBED).filter((c) => !c.silent);
  for (const c of candidates) if (!eligible.includes(c)) c.recommended = false;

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
  const unranked = eligible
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
  /** Channels the lookup already found: reused before Telegram is searched again. */
  channels?: (ChannelCandidate & { lastPost?: LastPost })[];
  /** The window that says which channels are silent; without it the default one. */
  lookbackHours?: number;
  keywords: string[];
  limit?: number;
}): Promise<SeedSuggestion> {
  const cfg = getConfig();
  const keywords = usableKeywords(input.keywords);
  const byId = new Map<string, tg.TgChannel>();
  const reused = new Set<string>();
  const lastPosts = new Map<string, LastPost>();
  for (const found of input.channels ?? []) {
    reused.add(found.tgId);
    lastPosts.set(found.tgId, found.lastPost ?? null);
    byId.set(found.tgId, { ...found, about: found.about ?? null, entity: null });
  }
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
  const describeBudget = Math.min(candidates.length, SEED_DESCRIBED);
  for (let i = 0; i < describeBudget; i++) {
    const ch = candidates[i] as tg.TgChannel;
    if (reused.has(ch.tgId)) continue; // a lookup channel: already described, nothing to resolve
    try {
      candidates[i] = await tg.describeChannel(ch);
    } catch {
      /* keep the candidate as-is */
    }
  }

  // When they last posted. What the lookup read isn't asked about again, and after a pause that was
  // refused nothing more is.
  for (let i = 0; i < describeBudget; i++) {
    const ch = candidates[i] as tg.TgChannel;
    if (reused.has(ch.tgId)) continue;
    try {
      lastPosts.set(ch.tgId, lastPostOf(await tg.fetchPosts(ch, { limit: LOOKUP_POSTS, sinceUnix: 0 })));
    } catch (err) {
      console.warn(`[planner] last post of ${ch.username ?? ch.title} not read:`, (err as Error).message);
      // A TelegramError's code. The library's own errors have numbers there.
      if ((err as tg.TelegramError).code === 'FLOOD_WAIT') break;
    }
  }
  const lastPostFor = (tgId: string): LastPost => lastPosts.get(tgId) ?? null;
  const nowUnix = Math.floor(Date.now() / 1000);
  const startUnix = nowUnix - (input.lookbackHours ?? cfg.crawl.lookbackHours) * 3600;

  let model: string | null = null;
  const reasons = new Map<string, { recommended: boolean; reason: string }>();
  if (candidates.length > 0) {
    try {
      const res = await chatJson({
        model: modelOf('planner', cfg),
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
              lastPost: lastPostText(lastPostFor(c.tgId), nowUnix),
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
      lastPost: lastPostFor(c.tgId),
      silent: isSilent(lastPostFor(c.tgId), startUnix, nowUnix),
    };
  });

  applySeedTargets(out, reasons);

  out.sort((a, b) => Number(b.recommended) - Number(a.recommended) || (b.participants ?? 0) - (a.participants ?? 0));
  return { candidates: out, keywordsUsed: keywords, model };
}
