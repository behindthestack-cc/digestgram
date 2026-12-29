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
    'How hard the writer thinks, and the proofreader up to low; the readers and the reconciler of your questions have efforts of their own under Settings. Minimal is about twice as fast and 2.4× cheaper on the writer; low writes a fuller synthesis.',
  name: 'Only for you — it labels the project in the sidebar and on every digest.',
  description:
    'What these channels talk about, in which language, and what would make a digest useful. The planner turns this into a brief.',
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

/** Beside the effort that the writer gets. Said of the default model by its name, so that it stays true with another. */
const WRITER_EFFORT_HINT =
  'With the writer minimax/minimax-m4, medium and higher often pay for one attempt that ends without a text.';

/** The same, of the Claude model that is asked in the writer's place. */
export const writerEffortHint = (claudeWriter: string | null): string =>
  claudeWriter ? `With the writer ${claudeWriter}, minimal is sent as low, and with none no effort is sent.` : WRITER_EFFORT_HINT;

export const GLOBAL_INFO = {
  reasoningEffort:
    'Applies to every model call that has no effort of its own: the writer, the proofreader (never harder than low) and the seed ranking. It also preselects the effort of new projects. Reasoning models spend their whole budget thinking unless this is capped, so “none” is only safe for non-reasoning models.',
  plannerReasoningEffort:
    'Applies to the planner\'s lookup, interview rounds and summary. They shape the brief that Jev, the readers and the writer are held to, so a wrong answer here costs you the digest — “high” is the default.',
  readerReasoningEffort:
    'Applies to the readers, who go through the posts for a digest or a question. They mostly extract: “low” found as much as “medium” for about half the cost, and more thinking can run a big part into its output limit.',
  reconcilerReasoningEffort:
    'Applies to the model that groups a question’s findings and writes the answer. “low” is the default: with more thinking it can fill all the room of a request and give no answer.',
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
