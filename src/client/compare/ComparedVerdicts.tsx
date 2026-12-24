// The two verdicts on one post: on a wide screen on one line, on a narrow one below each other.

import React from 'react';
import { Pill } from '../ui';
import { VerdictPills } from '../posts/VerdictPills';
import { SIDES } from './words';
import type { PagePost } from '../../shared/postPages';

export function ComparedVerdicts({ compared }: { compared: NonNullable<PagePost['compared']> }) {
  return (
    <dl className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
      {SIDES.map((side) => (
        <div key={side} className="flex min-w-0 flex-wrap items-center gap-1.5">
          <dt>
            <Pill>{side}</Pill>
          </dt>
          <dd className="flex flex-wrap gap-1.5">
            <VerdictPills verdict={compared[side]} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
