// The choice of a digest's length, with what the chosen one costs (#112).

import React from 'react';
import { Callout, Select, formatUsd } from '../ui';
import { DIGEST_LENGTHS, DIGEST_LENGTH_IDS, lengthWords, type CostRange, type DigestLength, type LengthChoice } from '../../shared/digestLength';

export function costWords({ min, max }: CostRange): string {
  return formatUsd(min) === formatUsd(max) ? formatUsd(max) : `${formatUsd(min)} to ${formatUsd(max)}`;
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
