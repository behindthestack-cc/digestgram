import { tokensOf } from '../shared/subscription.js';

/** What a model call cost. Its own module, because the tests replace the gateway module (llm.ts). */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Input with what was cached, plus output, of requests on the Claude subscription; absent when there were none. */
  subscriptionTokens?: number;
  /** How many of the output tokens were thinking, as far as the provider said so; absent when it never did. */
  thinkingTokens?: number;
}

export const zeroUsage: Usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

export function addUsage(a: Usage, b: Usage): Usage {
  const thinking = [a.thinkingTokens, b.thinkingTokens].filter((n) => n !== undefined);
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    costUsd: a.costUsd + b.costUsd,
    ...tokensOf({ subscriptionTokens: (a.subscriptionTokens ?? 0) + (b.subscriptionTokens ?? 0) }),
    ...(thinking.length ? { thinkingTokens: thinking.reduce((sum, n) => sum + n, 0) } : {}),
  };
}

/** What the model calls behind an error cost before it was thrown; null when nothing was paid for. */
export function paidUsage(err: unknown): Usage | null {
  return (err as { usage?: Usage } | null | undefined)?.usage ?? null;
}

/** Puts `spent` on an error, on top of what it already carries, and returns the same error to throw. */
export function withPaidUsage(err: unknown, spent: Usage): unknown {
  const paid = spent.inputTokens > 0 || spent.outputTokens > 0 || spent.costUsd > 0;
  if (paid && err instanceof Error) Object.assign(err, { usage: addUsage(paidUsage(err) ?? zeroUsage, spent) });
  return err;
}
