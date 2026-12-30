// The words for what shaped a collection, a selection and a digest: the pages show them, and the
// method note of an export says them. A value is formatted as text, or as a list of texts.

import type { AnalysisSnapshot, AnalysisSnapshotV2, CollectionSnapshot, DigestSnapshot, SelectionSnapshot, Value } from '../server/snapshot.js';
import { lengthLabel, lengthWords, type DigestLength } from './digestLength.js';
import { formatNumber } from './format.js';
import { KIND_WORDS, thresholdWords } from './selectionSettings.js';
import { modelName, onSubscription } from './subscription.js';
import { valueOf } from './snapshotValue.js';

export interface FieldWords {
  label: string;
  help?: string;
  format?: (v: any) => string | string[];
  /** The value is a model's name, which may break after a slash. */
  model?: true;
  /** The value is a text in the user's own words, which finds its own side. */
  ownWords?: true;
}

export interface SnapshotField extends FieldWords {
  value: Value<any>;
}

export const reconstructedWords = (from: string): string => `(reconstructed from ${from})`;

/** A value as text, with where it came from where it wasn't recorded; a list is one item each. */
export function valueText<T>(value: Value<T> | undefined, format: (v: T) => string | string[] = String): string | string[] {
  if (!value || value.origin === 'unknown') return 'unknown';
  const shown = format(valueOf(value) as T);
  const list = Array.isArray(shown) ? (shown.length === 0 ? 'none' : shown) : shown;
  if (value.origin === 'recorded') return list;
  const where = reconstructedWords(value.from);
  return Array.isArray(list) ? [...list, where] : `${list} ${where}`;
}

const yesNo = (v: boolean): string => (v ? 'yes' : 'no');
const listOrAll = (l: string[]) => (l.length ? l.join(', ') : 'all');
/** As the digest itself writes its window. */
export const utcTime = (unix: number): string => `${new Date(unix * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export const SELECTION_FIELDS: Record<string, FieldWords> = {
  'criteria.topicStatement': { label: 'Topic', ownWords: true },
  'criteria.coverage': { label: 'Coverage', format: (v: string[]) => v },
  'criteria.filterRules': { label: 'Filter rules', help: 'Posts to leave out.', format: (v: string[]) => v },
  'thresholds.relevanceThreshold': {
    label: 'Relevance threshold',
    help: 'A post needs at least this score (0 to 1) for how much it is on the topic.',
    format: thresholdWords,
  },
  'thresholds.minSignal': {
    label: 'Signal threshold',
    help: 'A post needs at least this score (0 to 1) for how much substance it has.',
    format: thresholdWords,
  },
  'jev.model': { label: 'Model', help: 'Jev, the model that answered about each post.', model: true },
  dropKinds: {
    label: 'Kinds of post dropped',
    format: (kinds: string[]) => (kinds.length ? kinds.map((k) => (KIND_WORDS as Record<string, string>)[k] ?? k).join(', ') : 'none'),
  },
  wording: { label: 'Wording of the questions', help: 'Changes when Jev is asked in other words.' },
  'jev.enabled': { label: 'Jev on', format: yesNo },
  'jev.askKind': { label: 'Ask for the kind of post', format: yesNo },
  'jev.maxCharsPerPost': { label: 'Characters per post sent' },
  'jev.maxPostsPerRequest': { label: 'Posts per request' },
  'jev.maxCharsPerRequest': { label: 'Characters per request' },
  'prefilter.minTextLength': { label: 'Shortest text kept' },
  'prefilter.minViews': { label: 'Fewest views' },
  'prefilter.dropForwards': { label: 'Drop forwards', format: yesNo },
  'prefilter.dropLinkOnly': { label: 'Drop posts that are only a link', format: yesNo },
  'prefilter.dropAdPatterns': { label: 'Drop adverts', format: yesNo },
  'prefilter.adPatterns': { label: 'Advert patterns', format: (v: string[]) => v },
  'prefilter.nearDuplicateThreshold': { label: 'Near-duplicate threshold' },
  'prefilter.languages': { label: 'Languages allowed', format: listOrAll },
  'prefilter.linkOnlyMinLetters': { label: 'Fewest letters for a link post' },
  'prefilter.scriptMinLetters': { label: 'Fewest letters to tell a script' },
  'prefilter.scriptMinShare': { label: 'Share of a script needed' },
  'prefilter.simhashBits': { label: 'Duplicate hash bits' },
  'prefilter.shingles': {
    label: 'Duplicate word groups',
    format: (s: { size: number; minWords: number }[]) => s.map((x) => `${x.size} words from ${x.minWords}`).join(', '),
  },
  'prefilter.languageScripts': {
    label: 'Scripts of languages',
    format: (s: Record<string, string>) => Object.entries(s).map(([l, x]) => `${l}: ${x}`).join(', '),
  },
};

/** The value of a selection's snapshot under such a key. */
export function selectionValue(snapshot: SelectionSnapshot, key: string): Value<unknown> {
  const [group, name] = key.split('.') as [keyof SelectionSnapshot, string?];
  return (name ? (snapshot[group] as unknown as Record<string, unknown>)[name] : snapshot[group]) as Value<unknown>;
}

/** The marks around the handle keep its brackets and sign in place after a name that reads from the right. */
const seedName = (s: { title: string; username: string | null }) => (s.username ? `${s.title} \u200e(@${s.username})\u200e` : s.title);

/** What a walk asked for, the few that matter first. The window's length and start are said apart. */
export function collectionFields({ walkTopic, seeds, window, walk, joinCap, gate, walkThresholds }: CollectionSnapshot): {
  main: SnapshotField[];
  more: SnapshotField[];
} {
  const list = (v: string[]) => v;
  return {
    main: [
      { label: 'Walk topic', help: 'Decided which channels the walk went to. Which posts are kept is up to each selection.', value: walkTopic.topicStatement, ownWords: true },
      { label: 'Coverage', value: walkTopic.coverage, format: list },
      { label: 'Seed channels', help: 'Where the walk started.', value: seeds, format: (v: Parameters<typeof seedName>[0][]) => v.map(seedName) },
    ],
    more: [
      { label: 'Filter rules', value: walkTopic.filterRules, format: list },
      { label: 'Window length in hours', value: window.hours },
      { label: 'Depth', help: 'How many hops from the seeds.', value: walk.depth },
      { label: 'Posts per channel', value: walk.postsPerChannel },
      { label: 'Similar channels per channel', value: walk.maxSimilarPerChannel },
      { label: 'Most channels', value: walk.maxChannelsTotal },
      { label: 'Walk: relevance threshold', help: 'The score a post needed to count for its channel when the walk decided where to go.', value: walkThresholds.relevanceThreshold },
      { label: 'Walk: signal threshold', value: walkThresholds.minSignal },
      { label: 'Join cap', help: 'The most channels the walk may join.', value: joinCap },
      { label: 'Gate: posts a channel needs', value: gate.expandMinKeptPosts },
      { label: 'Gate: channel score needed', value: gate.expandMinChannelScore },
      { label: 'Gate: posts the score is measured on', value: gate.gateSamplePosts },
    ],
  };
}

/** "7 days", "36 hours", or "unknown". */
export function windowLength(window: CollectionSnapshot['window'] | null): string {
  const n = valueOf(window?.hours);
  if (n === undefined) return 'unknown';
  const words = n % 24 === 0 ? `${n / 24} day${n === 24 ? '' : 's'}` : `${n} hour${n === 1 ? '' : 's'}`;
  return window?.hours.origin === 'reconstructed' ? `${words} (reconstructed)` : words;
}

const FILTER_STAGES = { auto: 'only when there is a lot to read', always: 'always', never: 'never' };
const modelOr = (none: string) => (v: string | null) => (v ? modelName(v) : none);

/** The settings of the filter model, which a digest written before 0.6.0 had between Jev and the writer. */
function filterRows({ models, limits }: AnalysisSnapshotV2): SnapshotField[] {
  return [
    { label: 'Filter model', help: 'Sorts the kept posts before the writer reads them.', value: models.filter, format: modelOr('not used'), model: true },
    { label: 'Use the filter model', value: limits.filterStage, format: (v: keyof typeof FILTER_STAGES) => FILTER_STAGES[v] },
    { label: 'A lot to read, in characters', value: limits.autoSkipFilterMaxChars, format: formatNumber },
    { label: 'Most posts for the filter model', help: 'Those with the best scores.', value: limits.filterInputCap, format: formatNumber },
    { label: 'Posts per filter request', value: limits.filterBatchPosts },
    { label: 'Characters per post, filter', value: limits.filterPostChars },
    { label: 'Filter temperature', value: limits.filterTemperature },
    { label: 'Most posts for the writer', help: 'The strongest first.', value: limits.maxItemsForWriter },
    { label: 'Most characters for the writer', value: limits.writerMaxInputChars, format: formatNumber },
    { label: 'Characters per post, writer', value: limits.writerPostChars },
    { label: 'Characters counted on top of each post', value: limits.postOverheadChars },
    { label: 'Characters of a stand-in summary', help: 'A post that the filter model said nothing about is summed up by its first words.', value: limits.mechanicalGistChars },
  ];
}

/** The settings of the readers, who read every post, and of what the writer got of it. */
function readerRows({ models, limits, readerReasoningEffort }: DigestSnapshot): SnapshotField[] {
  return [
    { label: 'Reader model', help: 'Reads every kept post before the writer does.', value: models.reader, format: modelName, model: true },
    { label: 'Reader effort', help: 'How hard the readers were asked to think.', value: readerReasoningEffort, format: (v: string | null) => v ?? 'not set' },
    { label: 'Characters per request to a reader', value: limits.partChars, format: formatNumber },
    { label: 'Most posts per request to a reader', value: limits.partPosts },
    { label: 'Reader temperature', value: temperatureShown(limits.readerTemperature, models.reader)! },
    { label: 'Most characters for the writer', value: limits.writerMaxInputChars, format: formatNumber },
    { label: 'Share of them for posts in full', help: 'The rest is for further posts, each as one sentence.', value: limits.fullShare, format: (v: number) => `${Math.round(v * 100)}%` },
    { label: 'Longest sentence of a reader', value: limits.gistChars },
    { label: 'Characters of a stand-in summary', help: 'A post that no reader answered about is summed up by its first words.', value: limits.mechanicalGistChars },
  ];
}

/** The length and the writer's instructions (#112). Empty for a digest from before, which says nothing of either. */
function lengthRows(snapshot: AnalysisSnapshot): SnapshotField[] {
  if (snapshot.version !== 3 || !snapshot.length || !snapshot.writerInstructions || !snapshot.ownInstructions) return [];
  return [
    { label: 'Length', value: snapshot.length, format: (v: DigestLength) => `${lengthLabel(v)}, ${lengthWords(v)}` },
    { label: 'Whose instructions to the writer', value: snapshot.ownInstructions, format: (own: boolean) => (own ? 'the project’s own' : 'the app’s') },
    { label: 'Instructions to the writer', value: snapshot.writerInstructions, format: (v: string) => v || 'none' },
  ];
}

/** A temperature as it is shown: the subscription takes none, which is not the same as one not recorded. */
export function temperatureShown(temperature: Value<number> | undefined, model: Value<string> | undefined): Value<number | string> | undefined {
  const id = valueOf(model);
  if (temperature?.origin !== 'unknown' || !id || !onSubscription(id)) return temperature;
  return { origin: 'recorded', recorded: 'not set: Claude Code has no option for it' };
}

/** What shaped a digest, apart from what its page shows first. */
export function digestSettings(snapshot: AnalysisSnapshot): SnapshotField[] {
  const { window, models, limits, proofreading, reasoningEffort, wording } = snapshot;
  return [
    ...lengthRows(snapshot),
    { label: 'Window from', value: window.sinceUnix, format: utcTime },
    { label: 'Window to', help: 'When the walk had read its last post. In a digest from before 0.5.0: when the writing began.', value: window.untilUnix, format: utcTime },
    { label: 'Writer model', value: models.writer, format: modelName, model: true },
    { label: 'Proofreading', value: proofreading, format: yesNo },
    { label: 'Proofreading model', value: models.proofread, format: modelOr('none'), model: true },
    { label: 'Jev model', help: 'Judged the posts of the selection.', value: models.jev, format: modelOr('Jev was off'), model: true },
    { label: 'Model effort', help: snapshot.version === 2 ? 'How hard the models were asked to think.' : 'How hard the writer was asked to think, and the proofreader up to low.', value: reasoningEffort, format: (v: string | null) => v ?? 'not set' },
    ...(snapshot.version === 2 ? filterRows(snapshot) : readerRows(snapshot)),
    { label: 'Most channels named to the writer', value: limits.writerMaxChannels },
    { label: 'Longest answer, in tokens', value: limits.writerMaxTokens, format: formatNumber },
    { label: 'Writer temperature', help: 'Higher means more varied wording.', value: temperatureShown(limits.temperature, models.writer)! },
    { label: 'Sections when the project names none', value: limits.sectionIds, format: (v: string[]) => v.join(', ') },
    { label: 'Wording of the requests', help: 'Changes when the models are asked in other words.', value: wording },
  ];
}

/** The languages of a digest's snapshot as the page names them. */
export const DIGEST_LANGUAGE_AUTO = 'that of the posts';

export const CRITERIA_FIELD_WORDS: Record<string, string> = { topicStatement: 'topic', coverage: 'coverage', filterRules: 'filter rules' };

export function selectionName(s: { name: string | null; runId: string | null }): string {
  return s.name ?? (s.runId ? 'Selection made by the run' : 'Selection');
}

export const PART_STATE_WORDS = { being_made: 'being made', finished: 'complete', incomplete: 'incomplete' } as const;
