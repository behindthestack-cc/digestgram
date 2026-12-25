// How far Jev's judgement was tried on comments in these languages.

import measurement from '../../shared/commentMeasurement.json' with { type: 'json' };
import { reliabilitySentence, type Measurement } from '../../shared/commentReliability.js';

const measured = measurement as Measurement;

/** For answers that are there: tried only where all of them came from the model and the wording that were measured. */
export function reliabilityOf(languages: string[], asked: { model: string; wording: number }[]): string | null {
  const untried = asked.find((a) => !measured.measured || a.model !== measured.jevModel || a.wording !== measured.wording);
  const { model, wording } = untried ?? asked[0] ?? { model: '', wording: 0 };
  return reliabilitySentence(languages, measured, { wording, jevModel: model });
}
