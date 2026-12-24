// The estimate and the button that starts. The estimate is never a barrier: the button says what it
// will cost, and a first click while that is still being worked out says so before anything starts.

import React, { useState } from 'react';
import { MessageCircleQuestion } from 'lucide-react';
import { Button } from '../ui';
import { timeWords, usdWords } from '../selection/words';
import { countWords } from '../../shared/words';
import type { QuestionEstimate } from '../../shared/questionForm';

export interface EstimateShown {
  /** The last one that arrived; it may belong to an earlier input. */
  estimate: QuestionEstimate | null;
  /** Whether it belongs to the input as it is now. */
  current: boolean;
  /** Why the newest one couldn't be had. */
  failed: string | null;
}

/** An expected cost as a button says it. */
export function costWords(usd: number | null): string {
  if (usd === null) return 'price unknown';
  if (usd === 0) return 'no cost';
  const words = usdWords(usd);
  return words.startsWith('under') ? words : `about ${words}`;
}

export function costLabel({ estimate, current, failed }: EstimateShown): string {
  if (failed) return 'cost unknown';
  if (!estimate || !current) return 'working out the cost…';
  return costWords(estimate.costUsd);
}

function sizeWords({ posts, parts, seconds }: QuestionEstimate): string {
  return `${countWords(posts, 'post', 'posts')} in ${countWords(parts, 'part', 'parts')}, then the written answer, ${timeWords(seconds)}.`;
}

/** What the cost rests on that nobody can know before, or why there is none. */
function costNote({ unpriced, assumedFindings, costUsd }: QuestionEstimate): string {
  if (costUsd === null) return ` The price of ${unpriced.join(' and ')} isn’t known.`;
  return assumedFindings > 0 ? ` The cost assumes about ${countWords(assumedFindings, 'finding', 'findings')}.` : '';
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
        </p>
      ) : null}
      {failed ? <p className="text-[13px] break-words text-bad">The cost couldn’t be worked out: {failed}</p> : null}
      <Button
        type="submit"
        variant="primary"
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

