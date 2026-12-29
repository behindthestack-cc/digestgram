/** A model's id that names the Claude subscription as its source (ADR 0013). A user never sees it. */
const PREFIX = 'claude-subscription/';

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
