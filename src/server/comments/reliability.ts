// How far Jev's judgement was tried on comments in these languages, for what the app asks today.

import measurement from '../../shared/commentMeasurement.json' with { type: 'json' };
import { reliabilitySentence, type Measurement } from '../../shared/commentReliability.js';
import { getConfig } from '../config.js';
import { COMMENTS_WORDING } from './question.js';

export const reliabilityIn = (languages: string[]): string | null =>
  reliabilitySentence(languages, measurement as Measurement, { wording: COMMENTS_WORDING, jevModel: getConfig().jev.model });
