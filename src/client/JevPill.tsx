import React from 'react';
import type { JevVerdict } from '../shared/types';
import { kindWords, reasonWords } from '../shared/reasons';
import { isWithoutAnswer } from '../shared/verdicts';
import { Pill } from './ui';

/** Jev's verdict on one post. A post without an answer has no scores, and isn't a drop. */
export function JevPill({ verdict }: { verdict: JevVerdict }) {
  if (isWithoutAnswer(verdict.reason)) {
    const why = verdict.reason === 'jev_refusal' ? 'it refused the post' : 'the request failed';
    return (
      <Pill tone="warn" wrap>
        without an answer from Jev: {why} (not a drop)
      </Pill>
    );
  }
  const kind = kindWords(verdict.kind, verdict.reason);
  return (
    <Pill tone={verdict.keep ? 'ok' : 'neutral'} wrap>
      jev {verdict.relevance.toFixed(2)}/{verdict.signal.toFixed(2)}
      {kind ? ` · ${kind}` : ''}
      {verdict.reason ? ` · ${reasonWords(verdict.reason)}` : ''}
    </Pill>
  );
}
