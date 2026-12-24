// The words for the values of a selection's snapshot, by their keys, for the pages that show them.

import React from 'react';
import { breakableId } from './ui';
import { textList, yesNo } from './SnapshotValue';
import { KIND_WORDS, thresholdWords } from '../shared/selectionSettings';

interface FieldWords {
  label: string;
  help?: string;
  format?: (v: any) => React.ReactNode;
}

const listOrAll = (l: string[]) => (l.length ? l.join(', ') : 'all');

export const SNAPSHOT_FIELDS: Record<string, FieldWords> = {
  'criteria.topicStatement': { label: 'Topic', format: (v) => <span dir="auto">{v}</span> },
  'criteria.coverage': { label: 'Coverage', format: textList },
  'criteria.filterRules': { label: 'Filter rules', help: 'Posts to leave out.', format: textList },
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
  'jev.model': { label: 'Model', help: 'Jev, the model that answered about each post.', format: breakableId },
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
  'prefilter.adPatterns': { label: 'Advert patterns', format: textList },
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

/** A value that a later version adds and this table doesn't know yet is shown under its key. */
export const fieldWords = (key: string): FieldWords => SNAPSHOT_FIELDS[key] ?? { label: key, format: (v) => JSON.stringify(v) };
