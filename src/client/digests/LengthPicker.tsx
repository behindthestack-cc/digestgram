// The choice of a digest's length, with what the chosen one costs (#112).

import React from 'react';
import { Callout, Select } from '../ui';
import { DIGEST_LENGTHS, DIGEST_LENGTH_IDS, lengthWords, type DigestLength, type LengthChoice } from '../../shared/digestLength';
import type { CostRange } from '../../shared/questionForm';
import { expectedUsd } from '../questions/EstimateStart';
import { expectedTokens, withExpected } from '../../shared/subscription';

/** "It costs $0.16 to $0.33"; where nothing is charged, what it takes on the subscription. */
export function costSentence(range: CostRange, subject = 'It'): string {
  const { costUsd, costHighUsd } = range;
  if (costUsd === null || costHighUsd === null) return `${subject} costs money`;
  const tokens = expectedTokens(range);
  if (costHighUsd === 0 && tokens) return `${subject} takes ${tokens}`;
  return `${subject} costs ${withExpected(expectedUsd(costUsd, costHighUsd), range)}`;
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
