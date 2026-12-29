// What Claude Code last said of the user's plan, and whether it holds back further requests (#180). Stored,
// so that it survives a restart; each entry counts until its reset time.

import { usageStop } from '../appSettings.js';
import { getSetting, openedReadOnly, setSetting } from '../db.js';
import { reachedWords, stopWords } from '../failureWords.js';
import { onSubscription } from '../../shared/subscription.js';
import type { UsageStop } from '../../shared/types.js';
import type { ClaudeReply, UsageLimit } from './claudeCode.js';

const WEEK = 'usage:week';
const REACHED = 'usage:reached';

/** Seconds since 1970. */
interface Week {
  used: number;
  resetsAt: number;
}

/** A limit of the plan that is reached, or one past which it goes on and charges dollars. */
interface Reached {
  resetsAt: number;
  window?: string;
  paidExtra?: boolean;
}

/** Where paid extra usage says no reset time, it is held this long. */
const UNKNOWN_RESET_SECONDS = 5 * 3600;

const now = () => Date.now() / 1000;

/** What a script that opened the database read-only was told: it holds until the script ends. */
const unstored = new Map<string, string>();

/** The stored entry, unless its time has passed. */
function holding<T extends { resetsAt: number }>(key: string): T | null {
  const stored = unstored.get(key) ?? getSetting(key);
  if (stored === null) return null;
  const entry = JSON.parse(stored) as T;
  return entry.resetsAt > now() ? entry : null;
}

function store(key: string, entry: Week | Reached): void {
  if (openedReadOnly()) unstored.set(key, JSON.stringify(entry));
  else setSetting(key, JSON.stringify(entry));
}

/** Within a week the share can only grow, and answers can come in another order than they were asked. */
function keepWeek({ used, resetsAt }: Week): void {
  const before = holding<Week>(WEEK);
  store(WEEK, { used: before?.resetsAt === resetsAt ? Math.max(used, before.used) : used, resetsAt });
}

/** The one that lasts longest stays. */
function keepReached(reached: Reached): void {
  if ((holding<Reached>(REACHED)?.resetsAt ?? 0) <= reached.resetsAt) store(REACHED, reached);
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
  const reached = holding<Reached>(REACHED);
  if (reached) return { words: reachedWords(model, reached), limit: { window: reached.window, resetsAt: reached.resetsAt } };
  const { on, percent } = usageStop();
  const week = holding<Week>(WEEK);
  if (!on || !week || week.used < percent / 100) return null;
  return { words: stopWords(model, week.used, percent, week.resetsAt), limit: { window: 'seven_day', resetsAt: week.resetsAt } };
}

/** Why a job that asks `id` isn't started now: without its chat model nothing useful would come out. Null when it can be. */
export function refusedStart(id: string | undefined): string | null {
  const claude = id === undefined ? null : onSubscription(id);
  return claude ? (heldBack(claude.name)?.words ?? null) : null;
}

export function usageStopView(): UsageStop {
  const week = holding<Week>(WEEK);
  return { ...usageStop(), used: week?.used ?? null, resetsAt: week?.resetsAt ?? null };
}
