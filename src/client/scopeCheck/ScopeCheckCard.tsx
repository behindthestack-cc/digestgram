// What a scope check says on the form of a question: one line while it runs, then one card with the
// result, one sentence of numbers and a link. The details are a page of their own.

import React from 'react';
import { Ban } from 'lucide-react';
import { Button, Callout } from '../ui';
import { ABOUT_ALL_POSTS, exampleHeading, numbersSentence, rareSentence, readingSentence, resultSentence, shownExamples, wideSentence } from '../../shared/scopeCheckWords';
import { costSentence } from '../../shared/checkWords';
import type { ScopeCheckView } from '../../shared/scopeCheck';
import { CARD_EXAMPLES } from '../../shared/scopeSearch';
import { Examples } from './Examples';
import { JudgeList } from './JudgeList';
import { judgeWords, youWords } from '../../shared/scopeJudgeWords';
import { runningWords } from './words';
import { WayOut } from './WayOut';
import { spentAnything } from '../../shared/subscription';

export function ScopeCheckCard({
  check,
  matches,
  cancelling,
  onCancel,
  onlyCommented,
  onJudged = () => {},
}: {
  onJudged?: (check: ScopeCheckView) => void;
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
          <a className="text-accent underline" href={`#/scope-check/${check.id}`}>
            Its result
          </a>
        </p>
      </Callout>
    );
  }
  // A failure is a note, and no box.
  if (check.status !== 'done') {
    return (
      <p data-scope-card className="text-[12.5px] break-words text-muted">
        {check.status === 'cancelled' ? 'The check was cancelled.' : `The check failed: ${check.error ?? 'no reason was recorded.'}`}
        {spentAnything(check) ? ` ${costSentence(check)}` : ''} Your question can be asked as before.
      </p>
    );
  }
  const m = check.measurement;
  const numbers = numbersSentence(m);
  const wide = wideSentence(m);
  const rare = rareSentence(m);
  // What a second model did stands on the page of the check; here only why it didn't read.
  const second = check.reading?.read ? null : readingSentence(check.reading, m.state);
  const fits = m.results.length === 1 && m.results[0] === 'fits';
  // Where all is well there is nothing to look into: the posts are on the page of the check.
  // Where a person's answers made it fit, the list stays, so that they can be taken back.
  const toJudge = fits && !m.judged ? null : judgeWords(check);
  // The list shows the posts in place of the examples.
  const examples = fits || toJudge ? [] : shownExamples(m, check.examples).slice(0, CARD_EXAMPLES);
  const heading = exampleHeading(examples, m);
  const you = youWords(m);
  return (
    <Callout tone={fits ? 'ok' : 'warn'}>
      <div className="space-y-1 break-words" data-scope-card>
        <p className="font-medium text-ink">{resultSentence(m)}</p>
        {you ? <p>{you}</p> : null}
        {onlyCommented ? <p>{ABOUT_ALL_POSTS}</p> : null}
        {numbers ? <p>{numbers}</p> : null}
        {wide ? <p>{wide}</p> : null}
        {rare ? <p>{rare}</p> : null}
        {second ? <p>{second}</p> : null}
        {check.search?.note ? <p>{check.search.note}</p> : null}
        {examples.length > 0 ? (
          <div className="space-y-1">
            <p className="font-medium text-ink">{heading.title}:</p>
            {heading.note ? <p>{heading.note}</p> : null}
            <Examples examples={examples} />
          </div>
        ) : null}
        {toJudge ? (
          <div className="space-y-1">
            <p className="font-medium text-ink">{toJudge}</p>
            <JudgeList check={check} onJudged={onJudged} boxed />
          </div>
        ) : null}
        {check.ownQuestion ? (
          <p className="line-clamp-3">
            Each post was asked a sentence you wrote: <bdi>{check.postQuestion}</bdi>
          </p>
        ) : null}
        <WayOut checkId={check.id} answers={check.toJudge?.map((p) => p.matters).join()} />
        <p>
          {costSentence(check)}{' '}
          <a className="text-accent underline" href={`#/scope-check/${check.id}`}>
            Details of the check{check.larger ? ', and a larger sample' : ''}
          </a>
        </p>
      </div>
    </Callout>
  );
}
