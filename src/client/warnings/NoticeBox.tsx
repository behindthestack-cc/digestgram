// A warning of combining or refreshing (#165), with a link to where what it suggests is done.

import React from 'react';
import { Callout } from '../ui';
import type { Notice } from '../../shared/combineWarnings';

export function NoticeBox({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return (
    <Callout tone="warn" title={notice.title}>
      <p className="break-words">
        {notice.unusual} {notice.meaning}
      </p>
      <p className="mt-1 break-words">
        {notice.tryThis}
        {notice.link ? (
          <>
            {' '}
            <a className="text-accent underline" href={notice.link.href}>
              {notice.link.label}
            </a>
          </>
        ) : null}
      </p>
    </Callout>
  );
}
