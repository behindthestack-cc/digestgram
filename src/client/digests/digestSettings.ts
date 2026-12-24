// The words for what shaped a digest, apart from what its page shows first.

import type React from 'react';
import { breakableId, formatNumber } from '../ui';
import { yesNo } from '../SnapshotValue';
import type { AnalysisSnapshot, Value } from '../../server/snapshot';

export interface DigestSetting {
  label: string;
  help?: string;
  value: Value<any>;
  format?: (v: any) => React.ReactNode;
}

/** As the digest itself writes its window. */
const time = (unix: number) => `${new Date(unix * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const FILTER_STAGES = { auto: 'only when there is a lot to read', always: 'always', never: 'never' };

export function digestSettings({ window, models, limits, proofreading, reasoningEffort, wording }: AnalysisSnapshot): DigestSetting[] {
  return [
    { label: 'Window from', value: window.sinceUnix, format: time },
    { label: 'Window to', help: 'When the walk had read its last post. In a digest from before 0.5.0: when the writing began.', value: window.untilUnix, format: time },
    { label: 'Writer model', value: models.writer, format: breakableId },
    { label: 'Filter model', help: 'Sorts the kept posts before the writer reads them.', value: models.filter, format: (v) => (v ? breakableId(v) : 'not used') },
    { label: 'Proofreading', value: proofreading, format: yesNo },
    { label: 'Proofreading model', value: models.proofread, format: (v) => (v ? breakableId(v) : 'none') },
    { label: 'Jev model', help: 'Judged the posts of the selection.', value: models.jev, format: (v) => (v ? breakableId(v) : 'Jev was off') },
    { label: 'Model effort', help: 'How hard the models were asked to think.', value: reasoningEffort, format: (v) => v ?? 'not set' },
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
    { label: 'Most channels named to the writer', value: limits.writerMaxChannels },
    { label: 'Longest answer, in tokens', value: limits.writerMaxTokens, format: formatNumber },
    { label: 'Writer temperature', help: 'Higher means more varied wording.', value: limits.temperature },
    { label: 'Sections when the project names none', value: limits.sectionIds, format: (v: string[]) => v.join(', ') },
    { label: 'Wording of the requests', help: 'Changes when the models are asked in other words.', value: wording },
  ];
}
