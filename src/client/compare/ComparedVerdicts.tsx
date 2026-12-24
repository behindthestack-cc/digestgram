// The two verdicts on one post: beside each other, on a narrow screen below each other.

import React from 'react';
import { Pill } from '../ui';
import { VerdictPills } from '../posts/VerdictPills';
import { SIDES } from './words';
import type { PagePost } from '../../shared/postPages';

export function ComparedVerdicts({ compared, names }: { compared: NonNullable<PagePost['compared']>; names: [string, string] }) {
  return (
    <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {SIDES.map((side, i) => (
        <div key={side} className="min-w-0 rounded-md border border-rule px-3 py-2">
          <dt className="text-[12px] leading-snug break-words text-muted">
            <Pill>{side}</Pill> <span className="font-medium text-ink">{names[i]}</span>
          </dt>
          <dd className="mt-1.5 flex flex-wrap gap-1.5">
            <VerdictPills verdict={compared[side]} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
