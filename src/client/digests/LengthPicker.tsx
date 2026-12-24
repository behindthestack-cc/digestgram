// The choice of a digest's length, with what the chosen one costs (#112).

import React from 'react';
import { Callout, Select } from '../ui';
import { DIGEST_LENGTHS, DIGEST_LENGTH_IDS, lengthWords, type DigestLength, type LengthChoice } from '../../shared/digestLength';
import type { CostRange } from '../../shared/questionForm';
import { usdRange } from '../../shared/format';

/** "It costs $0.16 to $0.33", with "about" before a single amount; as a question's costs are said. */
export function costSentence({ costUsd, costHighUsd }: CostRange): string {
  if (costUsd === null || costHighUsd === null) return 'It costs money';
  const words = usdRange(costUsd, costHighUsd);
  return `It costs ${words.startsWith('under') || words.includes(' to ') ? words : `about ${words}`}`;
}

export function LengthSelect({ value, onChange, className }: { value: DigestLength; onChange: (length: DigestLength) => void; className?: string }) {
  return (
    <Select aria-label="Length of the digest" value={value} onChange={(e) => onChange(e.target.value as DigestLength)} className={className}>
      {DIGEST_LENGTH_IDS.map((id) => (
        <option key={id} value={id}>
          {DIGEST_LENGTHS[id].label}, {lengthWords(id)}
        </option>
      ))}
    </Select>
  );
}

/** What to know of one length before starting: a model that can't write it. */
export function LengthWarning({ choice }: { choice: LengthChoice | undefined }) {
  return choice?.warning ? <Callout tone="warn">{choice.warning}</Callout> : null;
}
