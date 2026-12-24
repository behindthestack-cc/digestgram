// The words for a digest's length and instructions as its snapshot holds them (#112). One place for the
// page and, with #115, the method note of an export.

import type { AnalysisSnapshot } from '../server/snapshot.js';
import { lengthLabel, lengthWords, type DigestLength } from './digestLength.js';

/** Empty for a digest from before the lengths, which says nothing of either. */
export function lengthRows(snapshot: AnalysisSnapshot) {
  if (snapshot.version !== 3 || !snapshot.length || !snapshot.writerInstructions) return [];
  return [
    { label: 'Length', value: snapshot.length, format: (v: DigestLength) => `${lengthLabel(v)}, ${lengthWords(v)}` },
    {
      label: 'Instructions to the writer',
      help: snapshot.ownInstructions?.origin === 'recorded' && snapshot.ownInstructions.recorded ? 'The project’s own.' : 'The app’s.',
      value: snapshot.writerInstructions,
      format: (v: string) => v || 'none',
    },
  ];
}
