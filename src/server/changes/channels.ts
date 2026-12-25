// What became of each channel between two readings (#163).

import type { ChannelChange, ChannelWhy } from '../../shared/changes.js';
import type { ChannelRecord } from '../../shared/types.js';
import { wasRead } from './coverage.js';

/** A side's channels as its collection lists them, and what its walks say of the way they went. */
export interface ChannelSide {
  channels: ChannelRecord[];
  edges: { from: string; to: string }[];
  /** The ids of the seeds; null where nobody recorded them. */
  seeds: Set<string> | null;
  /** The ids of the channels any walk read. */
  read: Set<string>;
  posts: Map<string, number>;
  /** Whether its walks were done; one that broke off may not have got to a channel. */
  finished: boolean;
}

/** Why a channel that was read before wasn't read this time: what is known. */
function whyGone(tgId: string, before: ChannelSide, after: ChannelSide): { why: ChannelWhy; detail?: string } {
  const listed = after.channels.find((c) => c.tgId === tgId);
  if (listed?.status === 'failed') return { why: 'unreadable', ...(listed.reason ? { detail: listed.reason } : {}) };
  if (listed) return { why: 'not_reached' };
  if (before.seeds?.has(tgId) && after.seeds && !after.seeds.has(tgId)) return { why: 'not_in_seeds' };
  if (after.seeds?.has(tgId)) return { why: 'seed_not_found' };
  // An edge is stored for every recommendation, also for one over the limit of channels.
  if (after.edges.some((e) => e.to === tgId)) return { why: 'over_limit' };
  if (!after.finished) return { why: 'not_reached' };
  const asked = before.edges.filter((e) => e.to === tgId).map((e) => after.channels.find((c) => c.tgId === e.from));
  if (asked.some((c) => c?.status === 'gated_out')) return { why: 'led_gated_out' };
  return { why: 'not_recommended' };
}

export function channelChanges(before: ChannelSide, after: ChannelSide): ChannelChange[] {
  const byId = (side: ChannelSide) => new Map(side.channels.map((c) => [c.tgId, c]));
  const [a, b] = [byId(before), byId(after)];
  const ids = new Set([...before.read, ...after.read]);
  return [...ids].map((tgId): ChannelChange => {
    const old = a.get(tgId);
    const now = b.get(tgId);
    const shown = (after.read.has(tgId) ? now : old)!;
    const base = { tgId, title: shown.title, username: shown.username, posts: { earlier: before.posts.get(tgId) ?? 0, later: after.posts.get(tgId) ?? 0 } };
    if (before.read.has(tgId) && after.read.has(tgId)) {
      const renamed = {
        ...(old!.title !== now!.title ? { title: [old!.title, now!.title] as [string, string] } : {}),
        ...(old!.username !== now!.username ? { username: [old!.username, now!.username] as [string | null, string | null] } : {}),
      };
      return { ...base, state: 'both', ...(Object.keys(renamed).length ? { renamed } : {}) };
    }
    if (after.read.has(tgId)) return { ...base, state: 'new', why: old ? 'read_now' : 'came' };
    return { ...base, state: 'gone', ...whyGone(tgId, before, after) };
  });
}
