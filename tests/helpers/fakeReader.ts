// The stronger model of a scope check as the tests fake it: it answers from the marks of the posts.

import { vi } from 'vitest';
import type { Pipeline } from '../fixtures/bubble.js';

export const READER = 'deepseek/deepseek-v4.1-flash-1214';

export interface FakeReader {
  /** The posts of each request it got. */
  asks: { id: string; channel: string; text: string }[][];
  /** What one request is charged. */
  charge: number;
  down: boolean;
  /** Whether the next request fails. */
  fails: () => boolean;
  /** Whether a post matches. */
  says: (text: string) => boolean;
  reset(): void;
}

export function fakeReader(llm: Pipeline['llm']): FakeReader {
  const reader: FakeReader = {
    asks: [],
    charge: 0.0001,
    down: false,
    fails: () => false,
    says: (text) => text.includes('[match]'),
    reset() {
      reader.asks = [];
      reader.charge = 0.0001;
      reader.down = false;
      reader.fails = () => false;
      reader.says = (text) => text.includes('[match]');
    },
  };
  const chatting = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts: any) => {
    if (!opts.system?.startsWith('You read Telegram posts')) return chatting(opts);
    const posts = JSON.parse(opts.user) as FakeReader['asks'][number];
    reader.asks.push(posts);
    if (reader.down || reader.fails()) throw new Error('the model is down on purpose');
    const text = JSON.stringify(Object.fromEntries(posts.map((p) => [p.id, reader.says(p.text)])));
    return { model: opts.model, text, usage: { inputTokens: 300, outputTokens: 50, costUsd: reader.charge } };
  });
  return reader;
}
