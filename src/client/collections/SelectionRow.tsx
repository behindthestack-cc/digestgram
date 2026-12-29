// A selection with its size, cost and digests, as the collection and the project pages list it.

import { fromChangesWords } from '../../shared/changes';
import React from 'react';
import { BookOpen } from 'lucide-react';
import { Pill, formatDateTime, formatNumber, formatUsd } from '../ui';
import { AskAgain } from '../selection/AskAgain';
import { MadeFromItList } from '../madeFrom/MadeFromIt';
import { ResultName } from '../madeFrom/ResultName';
import { PART_STATE_WORDS, selectionName } from '../names';
import { quietGap } from '../warnings/ofSelection';
import type { DigestRef, SelectionSummary } from '../../shared/collections';
import { formula, COMBINED_OF_INCOMPLETE, hasIncompleteSide } from '../../shared/combine';
import { countWords } from '../../shared/words';
import { lengthLabel } from '../../shared/digestLength';
import { modelTextDirection } from '../../shared/textDirection';
import { priceWords } from '../../shared/subscription';

export function digestCost(d: DigestRef): string {
  if (d.costUsd !== null) return `writing cost ${priceWords(d.costUsd, d.subscriptionTokens)}`;
  if (d.runCostUsd !== null) return `whole run cost ${priceWords(d.runCostUsd, d.subscriptionTokens)}`;
  return d.subscriptionTokens ? `writing cost ${priceWords(null, d.subscriptionTokens)}` : 'cost unknown';
}

export function DigestRow({ digest }: { digest: DigestRef }) {
  return (
    <>
      <a href={`#/digest/${digest.id}`} className="flex items-start gap-2 py-1.5 text-[13px] hover:text-accent">
        <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
        <span className="min-w-0">
          <span className="break-words text-ink" dir={modelTextDirection(digest.title)}>
            {digest.title}
          </span>
          <span className="block text-[12px] text-muted">
            {digest.length ? `${lengthLabel(digest.length)} digest` : 'Digest'} of {formatDateTime(digest.createdAt)}
            {digest.posts !== null ? ` · ${countWords(digest.posts, 'post')}` : ''} · {digestCost(digest)}
          </span>
        </span>
      </a>
      <MadeFromItList items={digest.madeFromIt} className="pb-1 ps-5" />
    </>
  );
}

/** Where a selection chosen from findings came from (#113). */
function ChosenFrom({ from }: { from: NonNullable<SelectionSummary['fromFindings']> }) {
  return (
    <p className="mt-0.5 text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
      Chosen from findings of{' '}
      <ResultName name={from.question} href={from.deleted ? undefined : `#/analysis/${from.analysisId}`} />
      {from.deleted ? ', which was deleted' : ''}
    </p>
  );
}

export function SelectionRow({
  selection,
  incompleteCollection,
  offerNew,
}: {
  selection: SelectionSummary;
  incompleteCollection?: boolean;
  /** Offer to make a new selection from this one. */
  offerNew?: boolean;
}) {
  const { kept, read, withoutAnswer } = selection.stages;
  // With every post judged, all that is incomplete is the collection.
  const onlyCollection = incompleteCollection && selection.status === 'incomplete' && withoutAnswer === 0;
  const saysState = selection.status !== 'finished' && !quietGap(selection) && !onlyCollection;
  return (
    <div className="px-5 py-3">
      <a href={`#/selection/${selection.id}`} className="block hover:text-accent">
        <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
          <span className="min-w-0 break-words" dir="auto">
            {selectionName(selection)}
          </span>
          {incompleteCollection ? <Pill tone="warn">from an incomplete collection</Pill> : null}
          {saysState ? <Pill tone="warn">{PART_STATE_WORDS[selection.status]}</Pill> : null}
        </span>
        <span className="block text-[12.5px] text-muted">
          kept {formatNumber(kept)} of {countWords(read, 'post')}
          {withoutAnswer > 0 ? ` · ${formatNumber(withoutAnswer)} without an answer${selection.status === 'being_made' ? ' so far' : ''}` : ''}
          {selection.fromFindings || selection.combination || selection.fromChanges ? '' : ` · ${selection.costUsd === null ? 'cost unknown' : `Jev cost ${formatUsd(selection.costUsd)}`}`}
        </span>
      </a>
      {selection.fromFindings ? <ChosenFrom from={selection.fromFindings} /> : null}
      {selection.fromChanges ? (
        <p className="mt-0.5 text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">{fromChangesWords(selection.fromChanges)}</p>
      ) : null}
      {selection.combination ? (
        <p className="mt-0.5 text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
          Combined: {formula(selection.combination)}
        </p>
      ) : null}
      {selection.combination && hasIncompleteSide(selection.combination) ? <p className="mt-0.5 text-[12.5px] text-warn">{COMBINED_OF_INCOMPLETE}, so posts may be missing.</p> : null}
      {withoutAnswer > 0 && selection.status !== 'being_made' ? (
        <span className="mr-3 mt-1 inline-block text-[12.5px]">
          <AskAgain selectionId={selection.id} />
        </span>
      ) : null}
      {offerNew && selection.status !== 'being_made' && !selection.fromFindings && !selection.combination && !selection.fromChanges ? (
        <a href={`#/selection/${selection.id}/new`} className="mt-1 inline-block text-[12.5px] text-accent underline">
          New selection from this one
        </a>
      ) : null}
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
