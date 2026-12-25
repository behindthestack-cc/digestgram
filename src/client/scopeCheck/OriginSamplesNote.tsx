// How the two samples of a check of a combined selection divide among its origins (#162).

import React from 'react';
import { formatNumber } from '../ui';
import type { OriginSamples } from '../../shared/scopeCheck';

export function OriginSamplesNote({ origins }: { origins: OriginSamples | undefined }) {
  if (!origins) return null;
  return (
    <p className="text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
      Of the selected posts that were asked:{' '}
      {origins.names.map((name, i) => (
        <React.Fragment key={i}>
          {i > 0 ? ', ' : null}
          <bdi>{name}</bdi> {formatNumber(origins.selected[i]!)}
        </React.Fragment>
      ))}
      .{origins.both > 0 ? ` ${formatNumber(origins.both)} of them are of several origins and count under each.` : ''}
      {origins.leftOut > 0 ? ` The ${formatNumber(origins.leftOut)} left-out posts that were asked have the origin none: only posts that the combination holds have one.` : ''}
    </p>
  );
}
