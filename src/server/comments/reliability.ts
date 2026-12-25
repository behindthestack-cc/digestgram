// How far Jev's judgement was tried on comments in these languages.

import measurement from '../../shared/commentMeasurement.json' with { type: 'json' };
import { reliabilitySentence, type Measurement } from '../../shared/commentReliability.js';
import { getConfig } from '../config.js';
import { COMMENTS_WORDING } from './question.js';

const measured = measurement as Measurement;

/** For what the app asks today. */
export const reliabilityIn = (languages: string[]): string | null =>
  reliabilitySentence(languages, measured, { wording: COMMENTS_WORDING, jevModel: getConfig().jev.model });

/** For answers that are there: tried only where all of them came from the model and the wording that were measured. */
export function reliabilityOf(languages: string[], asked: { model: string; wording: number }[]): string | null {
  const untried = asked.find((a) => !measured.measured || a.model !== measured.jevModel || a.wording !== measured.wording);
  const { model, wording } = untried ?? asked[0] ?? { model: '', wording: 0 };
  return reliabilitySentence(languages, measured, { wording, jevModel: model });
}
