// A selection with its size, cost and digests, as the collection and the project pages list it.

import React from 'react';
import { BookOpen } from 'lucide-react';
import { Pill, formatDateTime, formatNumber, formatUsd } from '../ui';
import { PART_STATE_WORDS, selectionName } from '../names';
import type { DigestRef, SelectionSummary } from '../../shared/collections';

export function digestCost(d: DigestRef): string {
  if (d.costUsd !== null) return `writing cost ${formatUsd(d.costUsd)}`;
  return d.runCostUsd !== null ? `whole run cost ${formatUsd(d.runCostUsd)}` : 'cost unknown';
}

export function DigestRow({ digest }: { digest: DigestRef }) {
  return (
    <a href={`#/digest/${digest.id}`} className="flex items-start gap-2 py-1.5 text-[13px] hover:text-accent">
      <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
      <span className="min-w-0">
        <span className="break-words text-ink" dir="auto">
          {digest.title}
        </span>
        <span className="block text-[12px] text-muted">
          Digest of {formatDateTime(digest.createdAt)}
          {digest.posts !== null ? ` · ${formatNumber(digest.posts)} posts` : ''} · {digestCost(digest)}
        </span>
      </span>
    </a>
  );
}

export function SelectionRow({ selection }: { selection: SelectionSummary }) {
  const { kept, read, withoutAnswer } = selection.stages;
  return (
    <div className="px-5 py-3">
      <a href={`#/selection/${selection.id}`} className="block hover:text-accent">
        <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
          {selectionName(selection)}
          {selection.status !== 'finished' ? <Pill tone="warn">{PART_STATE_WORDS[selection.status]}</Pill> : null}
        </span>
        <span className="block text-[12.5px] text-muted">
          kept {formatNumber(kept)} of {formatNumber(read)} posts
          {withoutAnswer > 0 ? ` · ${formatNumber(withoutAnswer)} without an answer${selection.status === 'being_made' ? ' so far' : ''}` : ''} ·{' '}
          {selection.costUsd === null ? 'cost unknown' : `Jev cost ${formatUsd(selection.costUsd)}`}
        </span>
      </a>
      {selection.digests.length > 0 ? (
        <div className="mt-1 border-l-2 border-rule pl-3">
          {selection.digests.map((d) => (
            <DigestRow key={d.id} digest={d} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
