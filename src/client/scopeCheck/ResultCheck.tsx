// One line above an answer or a digest about its scope check (#148): the result, its number and a
// link; a result that says the selection isn't right as a warning. It follows a running check without
// a reload and holds nothing up.

import React, { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Callout } from '../ui';
import { ABOUT_ALL_POSTS, numbersSentence, resultSentence } from '../../shared/scopeCheckWords';
import { scopeWarning } from '../../shared/warnings';
import { costSentence, OWN_WRITER } from '../../shared/checkWords';
import type { LinkedCheck } from '../../shared/linkedCheck';
import { scopeApi } from './api';

const POLL_MS = 1500;

const linkTo = (id: string) => (
  <a className="text-accent underline" href={`#/scope-check/${id}`}>
    Details of the check
  </a>
);

type Of = 'analyses' | 'digests';

export function ResultCheckView({ of, linked: { known, check, why, ownWriter }, onlyCommented }: { of: Of; linked: LinkedCheck; onlyCommented?: boolean }) {
  if (!known) return null;
  if (why) return <p className="text-[13px] text-muted">No scope check was made. {why}</p>;
  if (!check || check.status === 'running') {
    return (
      <p role="status" className="text-[13px] text-muted">
        {of === 'digests' ? 'Still checking whether the filter kept what its criteria ask for' : 'Still checking whether the question fits the selection'} … {check ? linkTo(check.id) : null}
      </p>
    );
  }
  if (check.status !== 'done') {
    return (
      <p className="text-[13px] break-words text-muted">
        {check.status === 'cancelled' ? 'The scope check was cancelled.' : `The check failed: ${check.error ?? 'no reason was recorded.'}`}
        {check.costUsd > 0 ? ` ${costSentence(check.costUsd)}` : ''} {linkTo(check.id)}
      </p>
    );
  }
  const numbers = numbersSentence(check.measurement);
  const warning = scopeWarning(check);
  if (warning) {
    return (
      <Callout tone="warn" title={warning.title}>
        {ownWriter ? <p className="mb-1">{OWN_WRITER}</p> : null}
        {onlyCommented ? <p className="mb-1">{ABOUT_ALL_POSTS}</p> : null}
        <p className="break-words">
          <TriangleAlert className="mr-1 inline h-4 w-4" aria-hidden />
          {warning.unusual} {numbers}
        </p>
        <p className="mt-1">
          {warning.tryThis} {costSentence(check.costUsd)} {linkTo(check.id)}
        </p>
      </Callout>
    );
  }
  return (
    <p className="text-[13px] break-words text-muted">
      {resultSentence(check.measurement, check.about)} {numbers} {ownWriter ? `${OWN_WRITER} ` : ''}
      {onlyCommented ? `${ABOUT_ALL_POSTS} ` : ''}
      {costSentence(check.costUsd)} {linkTo(check.id)}
    </p>
  );
}

export function ResultCheck({ of, id, onlyCommented }: { of: Of; id: string; onlyCommented?: boolean }) {
  const [linked, setLinked] = useState<LinkedCheck | null>(null);
  const running = linked !== null && linked.known && !linked.why && (!linked.check || linked.check.status === 'running');
  useEffect(() => {
    let over = false;
    setLinked(null);
    const read = () =>
      scopeApi.linked(of, id).then(
        (r) => !over && setLinked(r),
        // A check that can't be read leaves the result as it is.
        () => {},
      );
    void read();
    return () => {
      over = true;
    };
  }, [of, id]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => scopeApi.linked(of, id).then(setLinked, () => {}), POLL_MS);
    return () => clearInterval(timer);
  }, [running, of, id]);
  return linked ? <ResultCheckView of={of} linked={linked} onlyCommented={onlyCommented} /> : null;
}
