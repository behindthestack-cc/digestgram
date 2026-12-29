// The estimate and the button that starts. The estimate is never a barrier: the button says what it
// will cost, and a first click while that is still being worked out says so before anything starts.

import React, { useState } from 'react';
import { MessageCircleQuestion } from 'lucide-react';
import { Button, formatNumber } from '../ui';
import { timeWords } from '../selection/words';
import { usdRange } from '../../shared/format';
import { countWords } from '../../shared/words';
import type { QuestionEstimate } from '../../shared/questionForm';
import { withExpected, type Expected } from '../../shared/subscription';

export interface EstimateShown {
  /** The last one that arrived; it may belong to an earlier input. */
  estimate: QuestionEstimate | null;
  /** Whether it belongs to the input as it is now. */
  current: boolean;
  /** Why the newest one couldn't be had. */
  failed: string | null;
}

/** An expected cost as a button says it. */
export function costWords(low: number | null, high: number | null = low, expected: Expected = {}): string {
  if (low === null || high === null) return withExpected('price unknown', expected);
  return withExpected(high === 0 ? null : expectedUsd(low, high), expected) || 'no cost';
}

/** A range, or “about” where both ends read the same. */
export function expectedUsd(low: number, high: number): string {
  const words = usdRange(low, high);
  return words.startsWith('under') || words.includes(' to ') ? words : `about ${words}`;
}

export function costLabel({ estimate, current, failed }: EstimateShown): string {
  if (failed) return 'cost unknown';
  if (!estimate || !current) return 'working out the cost…';
  return costWords(estimate.costUsd, estimate.costHighUsd, estimate);
}

/** The estimate as the trial's button says it: only the drawn posts' dollars and tokens. */
export function trialShown(shown: EstimateShown): EstimateShown {
  const trial = shown.estimate?.trial;
  return { ...shown, estimate: trial ? { ...shown.estimate!, tokens: undefined, tokensHigh: undefined, ...trial, posts: shown.estimate!.posts } : null };
}

function sizeWords({ posts, parts, seconds, comments }: QuestionEstimate): string {
  const under = comments && comments.posts < posts ? ` under ${formatNumber(comments.posts)} of them` : '';
  const size = comments ? `${countWords(posts, 'post')} with ${countWords(comments.read, 'comment')}${under},` : countWords(posts, 'post');
  return `${size} in ${countWords(parts, 'part')}, then the written answer, ${timeWords(seconds)}.`;
}

/** What the comments add, seen from what the same question costs without them. */
function withoutNote({ without }: QuestionEstimate): string {
  if (!without || without.costUsd === null || without.costHighUsd === null) return '';
  const dollars = without.costHighUsd === 0 && without.tokensHigh ? null : usdRange(without.costUsd, without.costHighUsd);
  return ` Without the comments: ${withExpected(dollars, without)}.`;
}

/** What the cost rests on that nobody can know before, or why there is none. */
function costNote({ unpriced, assumedFindings, assumedFindingsHigh, fromTrial, costUsd }: QuestionEstimate): string {
  if (costUsd === null) return ` The price of ${unpriced.join(' and ')} isn’t known.`;
  if (assumedFindingsHigh === 0) return '';
  const range = assumedFindings === assumedFindingsHigh ? 'about ' : `${formatNumber(assumedFindings)} to `;
  const assumed = ` The cost assumes ${range}${countWords(assumedFindingsHigh, 'finding', 'findings')}.`;
  return fromTrial ? `${assumed} Your trial of this question made it closer.` : assumed;
}

export function EstimateStart({
  shown,
  busy,
  onStart,
  label = 'Ask',
}: {
  shown: EstimateShown;
  busy: boolean;
  onStart: () => void;
  /** What the button says before the cost. */
  label?: string;
}) {
  const [warned, setWarned] = useState(false);
  const { estimate, current, failed } = shown;
  const waiting = !failed && (!estimate || !current);
  return (
    <div className="space-y-2">
      {estimate && !failed ? (
        <p className={`text-[13px] text-ink transition-opacity ${current ? '' : 'opacity-50'}`}>
          {sizeWords(estimate)}
          {costNote(estimate)}
          {withoutNote(estimate)}
        </p>
      ) : null}
      {failed ? <p className="text-[13px] break-words text-bad">The cost couldn’t be worked out: {failed}</p> : null}
      <Button
        type="submit"
        variant="primary"
        className="max-w-full text-left whitespace-normal!"
        loading={busy}
        icon={<MessageCircleQuestion className="h-4 w-4" />}
        onClick={(e) => {
          e.preventDefault();
          if (waiting && !warned) return setWarned(true);
          setWarned(false);
          onStart();
        }}
      >
        {label} · {costLabel(shown)}
      </Button>
      {warned && waiting ? (
        <p role="status" className="text-[12.5px] text-muted">
          The cost is still being worked out. Wait a moment, or press again to start without seeing it.
        </p>
      ) : null}
    </div>
  );
}

