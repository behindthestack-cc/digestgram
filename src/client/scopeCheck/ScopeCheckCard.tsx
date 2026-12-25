// What a scope check says on the form of a question: one line while it runs, then one card with the
// result, one sentence of numbers and a link. The details are a page of their own.

import React from 'react';
import { Ban } from 'lucide-react';
import { Button, Callout } from '../ui';
import { exampleHeading, numbersSentence, rareSentence, readingSentence, resultSentence, wideSentence, checkHref, ONLY_COMMENTED_WORDS } from '../../shared/scopeCheckWords';
import type { ScopeCheckView } from '../../shared/scopeCheck';
import { CARD_EXAMPLES } from '../../shared/scopeSearch';
import { Examples } from './Examples';
import { runningWords } from './words';
import { WayOut } from './WayOut';

export function ScopeCheckCard({
  check,
  matches,
  cancelling,
  onCancel,
  onlyCommented,
}: {
  check: ScopeCheckView;
  /** False when the question changed after the check. */
  matches: boolean;
  cancelling: boolean;
  onCancel: () => void;
  /** The question reads only the posts with the chosen comments. */
  onlyCommented?: boolean;
}) {
  if (check.status === 'running') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-[13px] text-ink">
          {matches ? 'Checking the question' : 'Checking your earlier question'}. {runningWords(check)}
        </p>
        <Button type="button" variant="danger" size="sm" loading={cancelling} onClick={onCancel} icon={<Ban className="h-3.5 w-3.5" />}>
          Cancel
        </Button>
      </div>
    );
  }
  if (!matches) {
    // Its sentence isn't repeated: “The question fits” would be read as said of the question above.
    return (
      <Callout tone="warn">
        <p data-scope-card>
          The last check was of an earlier question.{' '}
          <a className="text-accent underline" href={checkHref(check.id, onlyCommented)}>
            Its result
          </a>
        </p>
      </Callout>
    );
  }
  const m = check.measurement;
  const numbers = check.status === 'done' ? numbersSentence(m) : null;
  const wide = check.status === 'done' ? wideSentence(m) : null;
  const rare = check.status === 'done' ? rareSentence(m) : null;
  // A short form here; the whole of it is on the page of the check.
  const second = check.status !== 'done' ? null : check.reading?.read ? 'These counts are what a second model says match: they can be a third too high or too low.' : readingSentence(check.reading);
  const heading = exampleHeading(check.examples.slice(0, CARD_EXAMPLES));
  const fits = check.status === 'done' && m.results.length === 1 && m.results[0] === 'fits';
  return (
    <Callout tone={fits ? 'ok' : 'warn'}>
      <div className="space-y-1 break-words" data-scope-card>
        {check.status === 'done' ? (
          <p className="font-medium text-ink">{resultSentence(m)}</p>
        ) : (
          <p>{check.status === 'cancelled' ? 'The check was cancelled.' : `The check failed: ${check.error ?? 'no reason was recorded.'}`} Your question can be asked as before.</p>
        )}
        {onlyCommented && check.status === 'done' ? <p>{ONLY_COMMENTED_WORDS}</p> : null}
        {numbers ? <p>{numbers}</p> : null}
        {wide ? <p>{wide}</p> : null}
        {rare ? <p>{rare}</p> : null}
        {second ? <p>{second}</p> : null}
        {check.status === 'done' && check.search?.note ? <p>{check.search.note}</p> : null}
        {check.examples.length > 0 ? (
          <div className="space-y-1">
            <p className="font-medium text-ink">{heading.title}:</p>
            {heading.note ? <p>{heading.note}</p> : null}
            <Examples examples={check.examples.slice(0, CARD_EXAMPLES)} />
          </div>
        ) : null}
        {check.ownQuestion ? (
          <p className="line-clamp-3">
            Each post was asked a sentence you wrote: <bdi>{check.postQuestion}</bdi>
          </p>
        ) : null}
        {check.status === 'done' ? <WayOut checkId={check.id} /> : null}
        <p>
          <a className="text-accent underline" href={checkHref(check.id, onlyCommented)}>
            Details of the check{check.larger ? ', and a larger sample' : ''}
          </a>
        </p>
      </div>
    </Callout>
  );
}
