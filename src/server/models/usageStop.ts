// What Claude Code last said of the user's plan, and whether it holds back further requests (#180). Stored,
// so that it survives a restart; each entry counts until its reset time.

import { z } from 'zod';
import { usageStop } from '../appSettings.js';
import { getConfig } from '../config.js';
import { getSetting, openedReadOnly, setSetting } from '../db.js';
import { reachedWords, stopWords } from '../failureWords.js';
import { CLAUDE_PROBLEMS } from '../../shared/claudeWords.js';
import { onSubscription } from '../../shared/subscription.js';
import type { UsageStop } from '../../shared/types.js';
import { readersAtOnce } from '../util.js';
import { claudeCodeInstall, type ClaudeInstall, type ClaudeReply, type UsageLimit } from './claudeCode.js';

const WEEK = 'usage:week';
const REACHED = 'usage:reached';

/** `resetsAt` is in seconds since 1970. */
const week = z.object({ used: z.number(), resetsAt: z.number() });
type Week = z.infer<typeof week>;

/** A limit of the plan that is reached, or one past which it goes on and charges dollars. */
const reachedLimit = z.object({ resetsAt: z.number(), window: z.string().optional(), paidExtra: z.boolean().optional() });
type Reached = z.infer<typeof reachedLimit>;

/** Where paid extra usage says no reset time, it is held this long. */
const UNKNOWN_RESET_SECONDS = 5 * 3600;

/** Reset times closer than this are of the same week: nothing promises that two answers say the same second. */
const SAME_WEEK_SECONDS = 3600;

const now = () => Date.now() / 1000;

/** What a script that opened the database read-only was told: it holds until the script ends. */
const unstored = new Map<string, string>();

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The stored entry, unless its time has passed. One that can't be read says nothing, and the next answer replaces it. */
function holding<T extends { resetsAt: number }>(key: string, schema: z.ZodType<T>): T | null {
  const entry = schema.safeParse(parsed(unstored.get(key) ?? getSetting(key) ?? '')).data;
  return entry && entry.resetsAt > now() ? entry : null;
}

const weekNow = () => holding(WEEK, week);
const reachedNow = () => holding(REACHED, reachedLimit);

/** How many requests of jobs can be on their way when the stop comes. */
const atOnce = () => readersAtOnce(getConfig().llm.maxConcurrency);

function store(key: string, entry: Week | Reached): void {
  if (openedReadOnly()) unstored.set(key, JSON.stringify(entry));
  else setSetting(key, JSON.stringify(entry));
}

/** Within a week the share can only grow, and answers can come in another order than they were asked. */
function keepWeek({ used, resetsAt }: Week): void {
  const before = weekNow();
  const same = before !== null && Math.abs(before.resetsAt - resetsAt) < SAME_WEEK_SECONDS;
  store(WEEK, { used: same ? Math.max(used, before.used) : used, resetsAt });
}

/** The one that lasts longest stays. */
function keepReached(reached: Reached): void {
  if ((reachedNow()?.resetsAt ?? 0) <= reached.resetsAt) store(REACHED, reached);
}

function paidExtra(reached: UsageLimit | undefined, weekResetsAt: number | undefined): Reached {
  return { window: reached?.window, resetsAt: reached?.resetsAt ?? weekResetsAt ?? now() + UNKNOWN_RESET_SECONDS, paidExtra: true };
}

/** Keeps what a reply of Claude Code says of the plan. */
export function noteReply(reply: ClaudeReply): void {
  const { weekUsed, weekResetsAt, paidExtra: extra, reached } = reply.allowance ?? {};
  if (weekUsed !== undefined && weekResetsAt !== undefined) keepWeek({ used: weekUsed, resetsAt: weekResetsAt });
  // A refusal for a moment is no `usage-limit`, and says no time.
  if (!reply.ok && reply.failure === 'usage-limit' && reply.limit?.resetsAt !== undefined) {
    keepReached({ window: reply.limit.window, resetsAt: reply.limit.resetsAt });
  }
  if (extra) keepReached(paidExtra(reached, weekResetsAt));
}

/** Forgets what was kept: for a connection test that went through, after which a changed plan counts at once. */
export function clearUsage(): void {
  setSetting(WEEK, null);
  setSetting(REACHED, null);
}

/** Why `model`, as it is called, can't be asked now, with the limit that says so; null when it can. */
export function heldBack(model: string): { words: string; limit: UsageLimit } | null {
  const reached = reachedNow();
  if (reached) return { words: reachedWords(model, reached, atOnce()), limit: { window: reached.window, resetsAt: reached.resetsAt } };
  const { on, percent } = usageStop();
  const said = weekNow();
  if (!on || !said || said.used < percent / 100) return null;
  return { words: stopWords(model, said.used, percent, said.resetsAt), limit: { window: 'seven_day', resetsAt: said.resetsAt } };
}

/** Why a job that asks `id` isn't started now: without its chat model nothing useful would come out. Null when it can be. */
export function refusedStart(id: string | undefined): string | null {
  const claude = id === undefined ? null : onSubscription(id);
  return claude ? (heldBack(claude.name)?.words ?? null) : null;
}

const INSTALL_PROBLEMS: Record<Exclude<ClaudeInstall['found'], 'logged-in'>, string> = {
  'not-installed': CLAUDE_PROBLEMS['not-installed'],
  'logged-out': CLAUDE_PROBLEMS['not-logged-in'],
  outdated: CLAUDE_PROBLEMS.outdated,
  broken: CLAUDE_PROBLEMS['no-reply'],
};

/**
 * Why the models of `ids` that are on the Claude subscription can't be asked now, and what to do; null
 * when they can, or none is. It asks no model, so a login that is refused only shows when a job runs.
 */
export async function subscriptionUnusable(ids: string[]): Promise<string | null> {
  const claude = ids.map(onSubscription).find((model) => model !== null);
  if (!claude) return null;
  const held = heldBack(claude.name);
  if (held) return held.words;
  const { found } = await claudeCodeInstall();
  return found === 'logged-in' ? null : `${claude.name} can’t be asked now. ${INSTALL_PROBLEMS[found]} The Setup page says what to run.`;
}

export function usageStopView(): UsageStop {
  const said = weekNow();
  return { ...usageStop(), used: said?.used ?? null, resetsAt: said?.resetsAt ?? null, reachedUntil: reachedNow()?.resetsAt ?? null, atOnce: atOnce() };
}
