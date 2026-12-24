// What a scope check says on the form of a question: one line while it runs, then one card with the
// result, one sentence of numbers and a link. The details are a page of their own.

import React from 'react';
import { Ban } from 'lucide-react';
import { Button, Callout, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { numbersSentence, resultSentence, wideSentence } from '../../shared/scopeCheckWords';
import type { ScopeCheckView } from '../../shared/scopeCheck';

export function ScopeCheckCard({
  check,
  matches,
  cancelling,
  onCancel,
}: {
  check: ScopeCheckView;
  /** False when the question changed after the check. */
  matches: boolean;
  cancelling: boolean;
  onCancel: () => void;
}) {
  if (check.status === 'running') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-[13px] text-ink">
          Checking the question: {formatNumber(check.answered)} of {countWords(check.asked, 'post')} answered so far.
        </p>
        <Button type="button" variant="danger" size="sm" loading={cancelling} onClick={onCancel} icon={<Ban className="h-3.5 w-3.5" />}>
          Cancel
        </Button>
      </div>
    );
  }
  const m = check.measurement;
  const numbers = check.status === 'done' ? numbersSentence(m) : null;
  const wide = check.status === 'done' ? wideSentence(m) : null;
  const tone = !matches || check.status !== 'done' ? 'warn' : m.results.length === 1 && m.results[0] === 'fits' ? 'ok' : 'warn';
  return (
    <Callout tone={tone}>
      <div className="space-y-1 break-words" data-scope-card>
        {!matches ? <p className="font-semibold">This result belongs to an earlier question.</p> : null}
        {check.status === 'done' ? (
          <p className="font-medium text-ink">{resultSentence(m)}</p>
        ) : (
          <p>{check.status === 'cancelled' ? 'The check was cancelled.' : `The check failed: ${check.error ?? 'no reason was recorded.'}`} Your question can be asked as before.</p>
        )}
        {numbers ? <p>{numbers}</p> : null}
        {wide ? <p>{wide}</p> : null}
        <p>
          <a className="text-accent underline" href={`#/scope-check/${check.id}`}>
            Details of the check{check.status === 'done' && m.results.length !== 1 ? ', and a larger sample' : ''}
          </a>
        </p>
      </div>
    </Callout>
  );
}
