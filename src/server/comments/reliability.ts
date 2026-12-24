// The sentence of a comment set about how far Jev's judgement was tried. The languages are worked
// out from the stored texts when the page asks, and kept nowhere.

import measurement from '../../shared/commentMeasurement.json' with { type: 'json' };
import { languagesOfComments, reliabilitySentence, type Measurement } from '../../shared/commentReliability.js';
import type { Id } from '../../shared/types.js';
import { getConfig } from '../config.js';
import { commentTexts } from '../db/comments.js';
import { COMMENTS_WORDING } from './question.js';

export function reliabilityOfSet(setId: Id): string | null {
  return reliabilitySentence(languagesOfComments(commentTexts(setId)), measurement as Measurement, { wording: COMMENTS_WORDING, jevModel: getConfig().jev.model });
}
