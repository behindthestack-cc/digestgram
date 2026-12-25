// How the stored posts of a selection are judged with other settings. The preview and the job both
// judge here, so that a preview and the finished selection can't disagree.

import type { SelectionPostRow } from '../db.js';
import { judgeAgain } from '../pipeline/jev.js';
import { madeName, sameSettings, thresholdWords, type SelectionSettings } from '../../shared/selectionSettings.js';
import type { JevVerdict } from '../../shared/types.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import type { Source } from './source.js';

export interface JudgedPost extends SelectionPostRow {
  /** Jev's answer judged by the settings; the stored verdict when nothing is changed. */
  verdict: JevVerdict | null;
  /** Survives: kept by the prefilter and by Jev. */
  kept: boolean;
  /** The prefilter kept it and Jev gave no verdict: neither surviving nor dropped. */
  withoutAnswer: boolean;
}

const survives = (prefilter: string | null, verdict: JevVerdict | null) => prefilter !== 'drop' && verdict?.keep === true;

/**
 * Whether the settings differ from those the selection was made with, so that its answers are judged
 * again. With Jev off every post was kept unasked: there is nothing to judge, and whatever is asked
 * for, nothing changes.
 */
export const isChanged = (source: Source, settings: SelectionSettings): boolean =>
  !source.jevOff && (source.apply === true || !sameSettings(source.start.settings, settings));

/** The settings that count. Without Jev, then and now, only the prefilter's rules do. */
export const settingsThatCount = (source: Source, settings: SelectionSettings, asks: boolean): SelectionSettings =>
  source.jevOff && !asks ? { ...source.start.settings, prefilter: settings.prefilter } : settings;

/** The name of a new selection that was given none. */
export function nameFor(source: Source, settings: SelectionSettings, asks: boolean): string {
  // The first of a merged collection (#159) is named by what it starts from.
  if (source.fresh && sameSettings(source.start.settings, settings)) {
    return source.fresh.part === null ? 'The project’s criteria' : `Settings of “${source.fresh.part}”`;
  }
  if (sameSettings(source.start.settings, settings)) {
    if (asks) return 'Asked again';
    if (source.apply) return `Relevance from ${thresholdWords(settings.relevanceThreshold)}, Signal from ${thresholdWords(settings.minSignal)}`;
  }
  return madeName(source.start.settings, settingsThatCount(source, settings, asks), source.start.known);
}

export function judge(source: Source, rows: SelectionPostRow[], settings: SelectionSettings): JudgedPost[] {
  const again = isChanged(source, settings);
  return rows.map((row) => {
    const verdict = again && row.jev ? judgeAgain(row.jev, settings) : row.jev;
    return {
      ...row,
      verdict,
      kept: survives(row.prefilter, verdict),
      withoutAnswer: row.prefilter !== 'drop' && (!verdict || isWithoutAnswer(verdict.reason)),
    };
  });
}

/** Whether the post survives in the selection that is started from. */
export const survivedBefore = (row: SelectionPostRow): boolean => survives(row.prefilter, row.jev);
