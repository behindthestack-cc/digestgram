// Left-out posts that answer the question (#146): the post's own words, cut to a few lines, with the
// word that was found marked.

import React from 'react';
import { formatDay } from '../ui';
import type { ScopeExample } from '../../shared/scopeSearch';

export function Examples({ examples }: { examples: ScopeExample[] }) {
  if (examples.length === 0) return null;
  return (
    <ul className="space-y-2">
      {examples.map((e) => (
        <li key={e.postId} className="rounded-lg border border-rule bg-card p-3">
          <p dir="auto" className="text-[13px] break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
            {e.cutBefore ? '…' : ''}
            {e.parts.map((part, i) => (part.mark ? <mark key={i}>{part.text}</mark> : <React.Fragment key={i}>{part.text}</React.Fragment>))}
            {e.cutAfter ? '…' : ''}
          </p>
          <p className="mt-1 text-[12px] text-muted">
            <bdi>{e.channel}</bdi> · {formatDay(e.date)}
            {e.url ? (
              <>
                {' · '}
                <a className="text-accent underline" href={e.url} target="_blank" rel="noreferrer">
                  Open post
                </a>
              </>
            ) : null}
          </p>
        </li>
      ))}
    </ul>
  );
}
