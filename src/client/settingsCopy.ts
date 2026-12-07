/**
 * One place for the wording of every setting, so the project page and the new-project
 * wizard explain the same field in the same words.
 */
import type { EffortChoice, ReasoningEffort } from '../shared/types';

export const SETTINGS_INFO = {
  depth:
    'How many hops from the seeds. Each level adds the similar channels of the channels that survived filtering.',
  lookbackHours: 'How far back posts are read. Anything older is ignored.',
  postsPerChannel:
    'Newest posts read per channel, inside the window. More posts cost more Jev calls, not a longer digest.',
  maxChannelsTotal: 'Hard cap on channels read per run, whatever the depth.',
  maxSimilarPerChannel: 'How many similar channels one expanded channel may contribute.',
  language: "Language of the written digest. 'auto' follows the language of the posts.",
  reasoningEffort:
    'How hard the reasoning models think. Minimal is about twice as fast and 2.4× cheaper on the writer; low writes a fuller synthesis.',
  name: 'Only for you — it labels the project in the sidebar and on every digest.',
  description:
    'What these channels talk about, in which language, and what would make a digest useful. The planner turns this into a brief.',
  topicStatement: 'The contract every model is held to: what belongs in the digest.',
  exclusions: 'Never include these. They are filter rules: Jev and the filter model drop matching posts, and the writer never sees them.',
  keywords: 'Used to search Telegram for seed channels. Two or three words each works best.',
  seeds:
    'Where the walk starts. Pick the hubs of the bubble — the app finds the rest through Telegram’s similar-channels graph.',
} as const;

export const EFFORT_OPTIONS: { value: ReasoningEffort; label: string; note: string }[] = [
  { value: 'minimal', label: 'minimal', note: 'fastest, cheapest' },
  { value: 'low', label: 'low', note: 'default balance' },
  { value: 'medium', label: 'medium', note: 'slower, more thorough' },
  { value: 'high', label: 'high', note: 'slowest, most thorough' },
];

/** Global settings can also switch the effort off entirely. */
export const GLOBAL_EFFORT_OPTIONS: { value: EffortChoice; label: string; note: string }[] = [
  { value: 'minimal', label: 'minimal', note: 'fastest, cheapest' },
  { value: 'low', label: 'low', note: 'short reasoning' },
  { value: 'medium', label: 'medium', note: 'slower, more thorough' },
  { value: 'high', label: 'high', note: 'slowest, most thorough' },
  { value: 'none', label: 'none', note: 'send nothing — the provider decides' },
];

export const GLOBAL_INFO = {
  reasoningEffort:
    'Applies to every model call that has no effort of its own: the cheap filter, the writer and the seed ranking. It also preselects the effort of new projects. Reasoning models spend their whole budget thinking unless this is capped, so “none” is only safe for non-reasoning models.',
  plannerReasoningEffort:
    'Applies to the two planner steps that shape the whole run: the interview questions and the brief. The topic statement is the contract the classifier and the writer are held to, so a wrong answer here costs you the digest — “high” is the default.',
} as const;

/** The windows the project's lookback and "Run now" offer. */
export const WINDOW_OPTIONS: { hours: number; label: string }[] = [
  { hours: 24, label: '24 hours' },
  { hours: 48, label: '2 days' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '7 days' },
  { hours: 336, label: '14 days' },
];

/** The window options, plus the given window when it is not one of them (a stored or configured value). */
export function windowOptionsFor(hours: number): { hours: number; label: string }[] {
  return WINDOW_OPTIONS.some((o) => o.hours === hours) ? WINDOW_OPTIONS : [...WINDOW_OPTIONS, { hours, label: `${hours} hours` }];
}
