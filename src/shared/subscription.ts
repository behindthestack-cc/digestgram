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

/** A user names OpenRouter's models only: one of the subscription would send a single role around the switch. */
export const namesOpenRouter = (id: string): boolean => !id.trim().startsWith(PREFIX);

export const TYPED_REFUSED = 'The Claude subscription is chosen with the switch in Settings, not by a model’s name. Name an OpenRouter model, or leave it out.';

export interface SubscriptionModel {
  /** What Claude Code is asked for. */
  model: string;
  /** What the model is called, such as "Claude Haiku 5.5". */
  name: string;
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
