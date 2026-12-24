// What the method notes of a question and of a digest share: how their selection and collection
// were made. Everything is read from the stored snapshots with what the pages use to show them.

import { collectionDetail, selectionDetail } from '../db/overview.js';
import type { CollectionDetail, SelectionDetail } from '../../shared/collections.js';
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
import { DELETED_WORDS } from '../../shared/analysisWords.js';
import { CHOSEN_STAGE_WORDS, POST_STAGES, STAGE_COUNT_KEY, STAGE_WORDS } from '../../shared/postPages.js';
import { formatNumber, formatUsd } from '../../shared/format.js';
import { countWords } from '../../shared/words.js';
import type { Block } from './doc.js';

/** A dated moment, always with its zone. */
export const at = (iso: string): string => utcTime(Date.parse(iso) / 1000);

export const fieldFacts = (fields: SnapshotField[]): Block => ({
  facts: fields.map(({ label, value, format }) => [label, valueText(value, format)]),
});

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
  if (jevWasOff(s.snapshot)) blocks.push({ p: 'Jev was off: every post that passed the prefilter was kept without being judged, so its scores of 1.00 say nothing.' });
  for (const w of selectionWarnings(s, s.collection.status)) blocks.push({ p: [{ bold: w.title }, ` — ${w.unusual} ${w.meaning}`] });
  blocks.push(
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

function collectionBlocks(c: CollectionDetail): Block[] {
  const blocks: Block[] = [
    { h: 3, text: 'The collection and its walk' },
    {
      facts: [
        ['State', PART_STATE_WORDS[c.status]],
        ['Read', at(c.createdAt)],
        ['Posts read', formatNumber(c.counts.read)],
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
