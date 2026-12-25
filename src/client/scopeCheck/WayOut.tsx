// The one way out beside a result of a scope check (#149). It only links to the form that is there
// already: nothing is asked, made or saved here, and the address carries no more than the check's id.

import React, { useEffect, useState } from 'react';
import { scopeApi } from './api';
import type { Way, WayOut as Out } from '../../shared/wayOut';

const LABELS: Record<Way, string> = {
  thresholds: 'Lower the thresholds',
  wider: 'Make a wider selection',
  narrower: 'Make a narrower selection',
  collection: 'Collect new posts',
};

const hrefOf = (way: Way, selectionId: string, checkId: string): string =>
  way === 'collection' ? `#/new?check=${checkId}` : `#/selection/${selectionId}/new?check=${checkId}`;

export function WayOutView({ checkId, wayOut }: { checkId: string; wayOut: Out }) {
  const { way, quiet, sentence, selectionId } = wayOut;
  if (!way) return null;
  // With a sentence, lower thresholds alone can't do it.
  const label = way === 'thresholds' && sentence ? 'Change what the selection keeps' : LABELS[way];
  return (
    <div className="space-y-1" data-way-out>
      {sentence ? <p>{sentence}</p> : null}
      <p>
        <a
          className={quiet ? 'text-accent underline' : 'inline-block max-w-full rounded-md bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-[#9d3923]'}
          href={hrefOf(way, selectionId, checkId)}
        >
          {quiet ? `You can still ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label}
        </a>
      </p>
      {quiet ? null : <p className="text-[12.5px] text-muted">Opens a filled-in form. Pressing this makes nothing and costs nothing.</p>}
    </div>
  );
}

/** `answers`: a person's answers on the check's posts (#167); another way can follow from them. */
export function WayOut({ checkId, answers }: { checkId: string; answers?: string }) {
  const [found, setFound] = useState<{ checkId: string; wayOut: Out } | null>(null);
  useEffect(() => {
    let over = false;
    // A way out that can't be worked out leaves the result as it is.
    scopeApi.wayOut(checkId).then(
      (r) => !over && setFound({ checkId, wayOut: r.wayOut }),
      () => {},
    );
    return () => {
      over = true;
    };
  }, [checkId, answers]);
  // After an answer the old one stays until the new one is there: nothing below it jumps.
  return found?.checkId === checkId ? <WayOutView checkId={checkId} wayOut={found.wayOut} /> : null;
}
