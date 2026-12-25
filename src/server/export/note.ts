// What the method notes of a question and of a digest share: how their selection and collection
// were made. Everything is read from the stored snapshots with what the pages use to show them.

import { deletedWords, fromChangesWords, GONE_WORDS } from '../../shared/changes.js';
import { CHANGES_STAGE_WORDS } from '../../shared/postPages.js';
import { collectionDetail, selectionDetail } from '../db/overview.js';
import { refreshOf } from '../db/refreshLine.js';
import type { CollectionDetail, SelectionDetail } from '../../shared/collections.js';
import type { RefreshOf } from '../../shared/refresh.js';
import type { Id } from '../../shared/types.js';
import {
  collectionFields,
  PART_STATE_WORDS,
  selectionName,
  selectionValue,
  SELECTION_FIELDS,
  utcTime,
  valueText,
  windowLength,
  type FieldWords,
  type SnapshotField,
} from '../../shared/snapshotWords.js';
import { selectionWarnings } from '../../shared/selectionWarnings.js';
import { jevWasOff } from '../../shared/verdicts.js';
import { chosenFromWords, leftOutWords, NOTHING_ASKED, sourceSelectionId } from '../../shared/madeFrom.js';
import { COMBINED_OF_INCOMPLETE, formula, hasIncompleteSide, holdsSentence, neverHadWords, sideWords } from '../../shared/combine.js';
import { DELETED_WORDS } from '../../shared/analysisWords.js';
import { CHOSEN_STAGE_WORDS, COMBINED_STAGE_WORDS, POST_STAGES, STAGE_COUNT_KEY, STAGE_WORDS } from '../../shared/postPages.js';
import { formatNumber, formatUsd } from '../../shared/format.js';
import { countWords } from '../../shared/words.js';
import type { Block } from './doc.js';

/** A dated moment, always with its zone. */
export const at = (iso: string): string => utcTime(Date.parse(iso) / 1000);

/** A limit between 0 and 1, as a sentence says it. */
export const percent = (limit: number): string => `${Math.round(limit * 100)} %`;

/** A line of the app behind a text that may run from the right: as a piece of its own, or its first number would stand at its end. */
export const isolated = (line: string): string => `\u2066${line}\u2069`;

const fieldFacts = (fields: SnapshotField[]): Block => ({
  facts: fields.map(({ label, value, format }) => [label, valueText(value, format)]),
});

const PREFILTER_WORDS = 'The prefilter is a set of fixed rules, without a model.';
const JEV_WORDS =
  'Jev is the model that then judged each post left: how much it is on the topic (relevance) and how much substance it has (signal). A post under either threshold was dropped.';
const WALK_WORDS =
  'The walk began at the seed channels and went on to channels that Telegram calls similar. The gate is what the posts of a channel had to reach before it went on from there.';

const warningBlocks = (s: SelectionDetail): Block[] =>
  selectionWarnings(s, s.collection.status).map((w): Block => ({ p: [{ bold: w.title }, ` — ${w.unusual} ${w.meaning}`] }));

/** A selection chosen from findings: nothing judged the posts, so it has no criteria, thresholds or cost. */
function chosenBlocks(s: SelectionDetail, from: NonNullable<SelectionDetail['fromFindings']>): Block[] {
  return [
    { h: 3, text: 'The selection' },
    {
      facts: [
        ['Name', selectionName(s)],
        ['Made', at(s.createdAt)],
        ['State', PART_STATE_WORDS[s.status]],
      ],
    },
    { p: `${chosenFromWords(from)}“${from.question}”${from.deleted ? DELETED_WORDS : ''}.` },
    ...(from.filterWords ? [{ p: `Filter: ${from.filterWords}` } satisfies Block] : []),
    ...leftOutWords(from).map((p): Block => ({ p })),
    { p: NOTHING_ASKED },
    ...warningBlocks(s),
    { h: 4, text: 'Posts at each stage' },
    {
      facts: [
        ['Posts read', formatNumber(s.stages.read)],
        [CHOSEN_STAGE_WORDS.kept, formatNumber(s.stages.kept)],
        [CHOSEN_STAGE_WORDS.dropped_jev, formatNumber(s.stages.droppedByJev)],
      ],
    },
  ];
}

function selectionBlocks(s: SelectionDetail): Block[] {
  if (s.fromFindings) return chosenBlocks(s, s.fromFindings);
  if (s.combination) return combinedBlocks(s, s.combination);
  if (s.fromChanges) return changesBlocks(s, s.fromChanges);
  const blocks: Block[] = [{ h: 3, text: 'The selection' }];
  const from = sourceSelectionId(s.snapshot);
  blocks.push({
    facts: [
      ['Name', selectionName(s)],
      ['Made', at(s.createdAt)],
      ['State', PART_STATE_WORDS[s.status]],
      ['Jev cost', s.costUsd === null ? 'unknown' : formatUsd(s.costUsd)],
      ...(s.madeFromDeleted
        ? [['Made from', 'a selection that was deleted'] as [string, string]]
        : from
          ? [['Made from', 'another selection'] as [string, string]]
          : []),
    ],
  });
  blocks.push({ p: jevWasOff(s.snapshot) ? PREFILTER_WORDS : `${PREFILTER_WORDS} ${JEV_WORDS}` });
  if (jevWasOff(s.snapshot)) blocks.push({ p: 'Jev was off: every post that passed the prefilter was kept without being judged, so its scores of 1.00 say nothing.' });
  blocks.push(
    ...warningBlocks(s),
    { h: 4, text: 'Posts at each stage' },
    { facts: [['Posts read', formatNumber(s.stages.read)], ...POST_STAGES.map((stage): [string, string] => [STAGE_WORDS[stage], formatNumber(s.stages[STAGE_COUNT_KEY[stage]])])] },
    { h: 4, text: 'Criteria, thresholds and filter settings' },
  );
  if (!s.snapshot) return [...blocks, { p: 'unknown: nothing was kept about how this selection was made.' }];
  const snapshot = s.snapshot;
  blocks.push({
    facts: Object.entries(SELECTION_FIELDS).map(([key, { label, format }]: [string, FieldWords]) => [label, valueText(selectionValue(snapshot, key), format)]),
  });
  if (s.changed?.length) {
    blocks.push({ h: 4, text: 'Changed from the one it was made from' }, {
      facts: s.changed.map(({ key, first, second }): [string, string] => {
        const field = SELECTION_FIELDS[key];
        const text = (v: typeof first) => [valueText(v, field?.format ?? ((x) => JSON.stringify(x)))].flat().join('; ');
        return [field?.label ?? key, `${text(second)} (was ${text(first)})`];
      }),
    });
  }
  return blocks;
}

/** A group of two collections compared (#163): nothing judged the posts, so it says which group of which two. */
function changesBlocks(s: SelectionDetail, from: NonNullable<SelectionDetail['fromChanges']>): Block[] {
  const deleted = deletedWords(from.deleted);
  return [
    { h: 3, text: 'The selection' },
    {
      facts: [
        ['Name', selectionName(s)],
        ['Made', at(s.createdAt)],
        ['State', PART_STATE_WORDS[s.status]],
      ],
    },
    { p: fromChangesWords(from) },
    ...(from.group === 'gone' ? [{ p: GONE_WORDS } satisfies Block] : []),
    ...(deleted ? [{ p: deleted } satisfies Block] : []),
    { p: NOTHING_ASKED },
    ...warningBlocks(s),
    { h: 4, text: 'Posts at each stage' },
    {
      facts: [
        ['Posts read', formatNumber(s.stages.read)],
        [CHANGES_STAGE_WORDS.kept, formatNumber(s.stages.kept)],
        [CHANGES_STAGE_WORDS.dropped_jev, formatNumber(s.stages.droppedByJev)],
      ],
    },
  ];
}

/** A combined selection: nothing judged the posts again, so it says what was combined and how (#160). */
function combinedBlocks(s: SelectionDetail, c: NonNullable<SelectionDetail['combination']>): Block[] {
  return [
    { h: 3, text: 'The selection' },
    {
      facts: [
        ['Name', selectionName(s)],
        ['Made', at(s.createdAt)],
        ['State', PART_STATE_WORDS[s.status]],
      ],
    },
    { p: `It was combined from two selections, without a model: ${formula(c)}. ${holdsSentence(c)}` },
    ...c.sides.flatMap((side): Block[] => [
      { p: sideWords(side) },
      ...(side.neverHad ? [{ p: neverHadWords(side)! }] : []),
    ]),
    ...(hasIncompleteSide(c) ? [{ p: `${COMBINED_OF_INCOMPLETE}, so posts may be missing.` } satisfies Block] : []),
    ...warningBlocks(s),
    { h: 4, text: 'Posts at each stage' },
    {
      facts: [
        ['Posts read', formatNumber(s.stages.read)],
        [COMBINED_STAGE_WORDS.kept, formatNumber(s.stages.kept)],
        [COMBINED_STAGE_WORDS.dropped_jev, formatNumber(s.stages.droppedByJev)],
      ],
    },
  ];
}

const refreshFact = (of: RefreshOf | null): [string, string][] =>
  of ? [['Refresh of', `the collection ${of.name ? `“\u2068${of.name}\u2069” ` : ''}of ${at(of.createdAt)}${of.there ? '' : DELETED_WORDS}`]] : [];

/** A merged collection walked nowhere: what it was made from stands in the walk's place (#159). */
function mergedBlocks(c: CollectionDetail, merged: NonNullable<CollectionDetail['merged']>, of: RefreshOf | null): Block[] {
  return [
    { h: 3, text: 'The collection, merged from others' },
    { p: 'Nothing was walked for it: it holds the posts of its parts, each once. A post in several parts has the later reading of it.' },
    {
      facts: [
        ['State', PART_STATE_WORDS[c.status]],
        ['Merged', at(c.createdAt)],
        ...refreshFact(of),
        ...merged.parts.map((p): [string, string] => [
          isolated(p.shortName),
          `${countWords(p.posts, 'post')}, ${countWords(p.channels, 'channel')}, ${p.from === null ? 'window unknown, read' : `from ${at(new Date(p.from * 1000).toISOString())} to`} ${at(new Date(p.to * 1000).toISOString())}`,
        ]),
        ['Posts in more than one part', formatNumber(merged.postsInSeveral)],
        ['Posts with a text that differs between parts', formatNumber(merged.editedPosts)],
        ['Without text', formatNumber(c.counts.withoutText)],
        ['Channels', formatNumber(c.channelCount)],
      ],
    },
  ];
}

const SAME_CHANNELS_WORDS =
  'No walk: it read the same channels as the collection it is a refresh of. Their depth and how they were found are those of that collection’s walk.';

function collectionBlocks(c: CollectionDetail): Block[] {
  const of = refreshOf('collection', c.id);
  if (c.merged) return mergedBlocks(c, c.merged, of);
  const blocks: Block[] = [
    { h: 3, text: of?.sameChannels ? 'The collection' : 'The collection and its walk' },
    { p: of?.sameChannels ? SAME_CHANNELS_WORDS : WALK_WORDS },
    {
      facts: [
        ['State', PART_STATE_WORDS[c.status]],
        ['Read', at(c.createdAt)],
        ...refreshFact(of),
        ['Without text', formatNumber(c.counts.withoutText)],
        ['Channels reached', countWords(c.channelCount, 'channel')],
      ],
    },
  ];
  if (!c.snapshot) return [...blocks, { p: 'unknown: nothing was kept about how this collection was made.' }];
  const { window } = c.snapshot;
  const { main, more } = collectionFields(c.snapshot);
  return [
    ...blocks,
    fieldFacts(main),
    { facts: [['Window', windowLength(window)], ['Window from', valueText(window.sinceUnix, utcTime)]] },
    fieldFacts(more),
  ];
}

/** How the posts were gathered and filtered; unknown where the selection says nothing. */
export function originBlocks(selectionId: Id | null): Block[] {
  const selection = selectionId ? selectionDetail(selectionId) : null;
  if (!selection) return [{ h: 3, text: 'The selection' }, { p: 'unknown: nothing was kept about which selection this came from.' }];
  const collection = collectionDetail(selection.collection.id);
  return [...selectionBlocks(selection), ...(collection ? collectionBlocks(collection) : [])];
}
