// The seed channels of a project and of the walks of its collections (#165).

import type { Id } from './types.js';

export interface Seed {
  tgId: Id;
  username: string | null;
  title: string;
  participants: number | null;
}

export const seedName = (s: Pick<Seed, 'username' | 'title'>): string => (s.username ? `@${s.username}` : s.title);

/** Every channel of these lists, once, in the order it first appears. */
export function earlierSeeds(lists: (Seed[] | undefined)[]): Seed[] {
  const byId = new Map<Id, Seed>();
  for (const seed of lists.flatMap((l) => l ?? [])) if (!byId.has(seed.tgId)) byId.set(seed.tgId, seed);
  return [...byId.values()];
}

/** A link by which people are invited into a private channel, or one to a post in it: it holds no name to search for. */
export const isPrivateLink = (typed: string): boolean => /^(?:https?:\/\/)?(?:t|telegram)\.me\/(?:\+|joinchat\/|c\/)/i.test(typed.trim());

/** What to search Telegram for: a link or an @name stands for the name in it, so that both find the channel. */
export function searchTerm(typed: string): string {
  const text = typed.trim();
  const link = /^(?:https?:\/\/)?(?:t|telegram)\.me\/(?:s\/)?([^/?#]+)/i.exec(text);
  return link?.[1] ?? text.replace(/^@/, '');
}

/** The keywords that Telegram is searched for: trimmed, 2 characters or more, each once, the first six. */
export const usableKeywords = (keywords: string[]): string[] =>
  [...new Set(keywords.map((k) => k.trim()).filter((k) => k.length >= 2))].slice(0, 6);
