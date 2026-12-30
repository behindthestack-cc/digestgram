import { formatNumber, formatUsd } from './format.js';

/** A model's id that names the Claude subscription as its source (ADR 0013). A user never sees it. */
const PREFIX = 'claude-subscription/';

/** The model of each chat role while the switch is on the Claude subscription, in exact versions. */
export const CLAUDE_MODELS = {
  planner: `${PREFIX}claude-sonnet-5-5`,
  /** What a walk's numbers name as its filter; no request is made with it. */
  filter: `${PREFIX}claude-haiku-5-5`,
  reader: `${PREFIX}claude-haiku-5-5`,
  reconciler: `${PREFIX}claude-sonnet-5-5`,
  writer: `${PREFIX}claude-sonnet-5-5`,
  proofreader: `${PREFIX}claude-haiku-5-5`,
  second: `${PREFIX}claude-sonnet-5-5`,
} as const;

export type Role = keyof typeof CLAUDE_MODELS;

/** The roles whose Claude model Settings lets the user choose: each one that makes requests. */
export const CHOSEN_ROLES = ['planner', 'reader', 'reconciler', 'writer', 'proofreader', 'second'] as const satisfies readonly Role[];
export type ChosenRole = (typeof CHOSEN_ROLES)[number];

/** As Settings and a refusal name a role. */
export const ROLE_NAMES: Record<ChosenRole, string> = {
  planner: 'Planner',
  reader: 'Reader',
  reconciler: 'Reconciler',
  writer: 'Writer',
  proofreader: 'Proofreader',
  second: 'Second model of a scope check',
};

/** The id that the app asks and records for a Claude model, which `bare` is without the source. */
export const claudeId = (bare: string): string => `${PREFIX}${bare}`;
export const bareClaudeModel = (id: string): string => id.slice(PREFIX.length);
/** What a Claude model is called, from its id without the source. */
export const claudeName = (bare: string): string => onSubscription(claudeId(bare))!.name;

/**
 * A model named with its version, such as `claude-haiku-5-5` or `claude-3-5-haiku-20241022`. An alias such as
 * `sonnet`, `latest` or a `[1m]` variant would change what is asked without notice.
 */
export const isExactModel = (model: string): boolean => /^claude-(?!.*latest)(?:[a-z]+(?:-\d+)+|(?:\d+-)+[a-z]+(?:-\d+)*)$/.test(model);

export const NOT_EXACT = 'Name an exact version of a Claude model, such as claude-haiku-5-5. An alias such as “sonnet” or “latest” would change what is asked without notice.';

/** A user names OpenRouter's models only: one of the subscription would send a single role around the switch. */
export const namesOpenRouter = (id: string): boolean => !id.trim().startsWith(PREFIX);

export const TYPED_REFUSED = 'The Claude subscription is chosen with the switch in Settings, not by a model’s name. Name an OpenRouter model, or leave it out.';

/** Claude Code knows three levels, and no way to turn thinking off. Where no effort is set, none is sent. */
export const claudeEffort = (effort: string | null): 'low' | 'medium' | 'high' | null =>
  effort === null || effort === 'medium' || effort === 'high' ? effort : 'low';

/** The effort as a request to this model carries it, which is what a snapshot records. */
export const effortSent = <T extends string>(id: string, effort: T | null) => (onSubscription(id) ? claudeEffort(effort) : effort);

export interface SubscriptionModel {
  /** What Claude Code is asked for. */
  model: string;
  /** What the model is called, such as "Claude Haiku 5.5". */
  name: string;
}

/** A model as a page, an export or a message names it: with its source where that is the subscription. */
export function modelName(id: string): string {
  const claude = onSubscription(id);
  return claude ? `${claude.name} on your Claude subscription` : id;
}

/**
 * What a piece of work cost: OpenRouter's dollars, and the tokens used on the subscription, which
 * cost none. The tokens are absent, not 0, where none were used: stored results and answers of
 * OpenRouter stay as they were.
 */
export interface Spent {
  costUsd: number;
  subscriptionTokens?: number;
}

/** The tokens of anything that may carry some, to put into an object beside its dollars. */
export const tokensOf = ({ subscriptionTokens }: { subscriptionTokens?: number | null }): { subscriptionTokens?: number } =>
  subscriptionTokens ? { subscriptionTokens } : {};

export const spentOf = (usage: Spent): Spent => ({ costUsd: usage.costUsd, ...tokensOf(usage) });

export const addSpent = (a: Spent, b: Spent): Spent => ({
  costUsd: a.costUsd + b.costUsd,
  ...tokensOf({ subscriptionTokens: (a.subscriptionTokens ?? 0) + (b.subscriptionTokens ?? 0) }),
});

/** What a run took, together with those it went on from. */
export const spentWithBefore = ({ cost, continues }: { cost: { totalUsd: number; subscriptionTokens?: number }; continues?: Spent }): Spent =>
  addSpent(continues ?? { costUsd: 0 }, { costUsd: cost.totalUsd, ...tokensOf(cost) });

/** Whether anything was used at all, in dollars or in tokens. */
export const spentAnything = ({ costUsd, subscriptionTokens }: Spent): boolean => costUsd > 0 || Boolean(subscriptionTokens);

/** The tokens a piece of work is expected to take on the subscription; absent where it asks nothing there. */
export interface Expected {
  tokens?: number;
  /** The high end, where the estimate is a range. */
  tokensHigh?: number;
}

const tokenWords = (tokens: string): string => `${tokens} tokens on your Claude subscription`;

/** An estimate is rough, so it is said with two digits. */
const rough = (tokens: number): string => formatNumber(Number(tokens.toPrecision(2)));

/** “about 150,000 tokens on your Claude subscription”, or a range; null where none are expected. */
export function expectedTokens({ tokens, tokensHigh = tokens }: Expected): string | null {
  if (!tokensHigh) return null;
  const [low, high] = [rough(tokens ?? tokensHigh), rough(tokensHigh)];
  return tokenWords(low === high ? `about ${high}` : `about ${low} to ${high}`);
}

/** An estimate's dollars and tokens. `dollars` is null where nothing is charged, so that only the tokens are said. */
export function withExpected(dollars: string | null, expected: Expected): string {
  return [dollars, expectedTokens(expected)].filter(Boolean).join(' · ');
}

/** A price as it is shown: the dollars, the tokens, or both. Dollars of nothing aren't said beside tokens. */
export function priceWords(usd: number, subscriptionTokens?: number, dollars: (usd: number) => string = formatUsd): string {
  if (!subscriptionTokens) return dollars(usd);
  const tokens = tokenWords(formatNumber(subscriptionTokens));
  return usd ? `${dollars(usd)} · ${tokens}` : tokens;
}

/** The model of an id that is on the Claude subscription; null for every other id. */
export function onSubscription(id: string): SubscriptionModel | null {
  if (!id.startsWith(PREFIX)) return null;
  const model = id.slice(PREFIX.length);
  const parts = model.replace(/^claude-/, '').split('-');
  const words = parts.filter((p) => !/^\d+$/.test(p)).map((p) => p.charAt(0).toUpperCase() + p.slice(1));
  // A date at the end of an id is not part of the version.
  const version = parts.filter((p) => /^\d{1,3}$/.test(p)).join('.');
  return { model, name: ['Claude', ...words, version].filter(Boolean).join(' ') };
}
