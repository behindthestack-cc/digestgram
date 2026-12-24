// How the stored posts of a selection are judged with other settings. The preview and the job both
// judge here, so that a preview and the finished selection can't disagree.

import type { SelectionPostRow } from '../db.js';
import { judgeAgain } from '../pipeline/jev.js';
import { sameSettings, type SelectionSettings } from '../../shared/selectionSettings.js';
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

/** Whether the settings differ from those the selection was made with, so that its answers are judged again. */
export const isChanged = (source: Source, settings: SelectionSettings): boolean => !sameSettings(source.start.settings, settings);

export function judge(source: Source, rows: SelectionPostRow[], settings: SelectionSettings): JudgedPost[] {
  // With Jev off every post was kept unasked, and there is nothing to judge.
  const again = isChanged(source, settings) && !source.jevOff;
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
