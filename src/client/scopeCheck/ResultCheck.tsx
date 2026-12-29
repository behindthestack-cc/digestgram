// One line above an answer or a digest about its scope check (#148): the result, its number and a
// link; a result that says the selection isn't right as a warning. It follows a running check without
// a reload and holds nothing up.

import React, { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, Callout, formatNumber, formatUsd } from '../ui';
import { ABOUT_ALL_POSTS, numbersSentence, readingSentence, resultSentence } from '../../shared/scopeCheckWords';
import { scopeWarning } from '../../shared/warnings';
import { costSentence, DIGEST_CHECK_CAN_TELL, DIGEST_CHECK_UNREAD, OWN_WRITER, toReadWords } from '../../shared/checkWords';
import type { DigestOffer, LinkedCheck } from '../../shared/linkedCheck';
import { useFollow } from '../runs/useFollow';
import { asksAgain } from '../runs/follow';
import { TRYING } from '../runs/NotLoaded';
import { scopeApi } from './api';
import { youWords } from '../../shared/scopeJudgeWords';
import { expectedTokens, spentAnything } from '../../shared/subscription';

const POLL_MS = 1500;

const linkTo = (id: string) => (
  <a className="text-accent underline" href={`#/scope-check/${id}`}>
    Details of the check
  </a>
);

type Of = 'analyses' | 'digests';

/** The button of a digest’s check, which waits for it (#151). */
function Offer({ limitUsd, tokens, readsUpTo, busy, error, onStart }: DigestOffer & { busy?: boolean; error?: string | null; onStart?: () => void }) {
  // A digest's check asks Jev nothing, so on the subscription there are no dollars to name.
  const cost = tokens ? expectedTokens({ tokens }) : limitUsd > 0 ? `at most ${formatUsd(limitUsd)}` : 'free';
  const reads = limitUsd > 0 || tokens;
  return (
    <div className="space-y-1">
      <Button type="button" className="max-w-full text-left whitespace-normal!" loading={busy} onClick={onStart}>
        Check what the filter left out · {cost}
      </Button>
      <p className="text-[12.5px] text-muted">
        {reads ? DIGEST_CHECK_CAN_TELL : DIGEST_CHECK_UNREAD}
        {readsUpTo ? ` A second model reads at most ${formatNumber(readsUpTo)} posts.` : ''}
      </p>
      {error ? <p className="text-[12.5px] break-words text-muted">{error}</p> : null}
    </div>
  );
}

interface ViewProps {
  of: Of;
  linked: LinkedCheck;
  onlyCommented?: boolean;
  busy?: boolean;
  error?: string | null;
  onStart?: () => void;
}

export function ResultCheckView({ of, linked, onlyCommented, busy, error, onStart }: ViewProps) {
  const { known, check, why, ownWriter, offer } = linked;
  const button = offer ? <Offer {...offer} busy={busy} error={error} onStart={onStart} /> : null;
  // Where the button is, the reason that none was made goes without saying.
  if (offer && !check) return button;
  if (why) return <p className="text-[13px] text-muted">No scope check was made. {why}</p>;
  if (!known) return null;
  if (!check || check.status === 'running') {
    return (
      <p role="status" className="text-[13px] text-muted">
        {of === 'digests' ? 'Still checking whether the filter kept what its criteria ask for' : 'Still checking whether the question fits the selection'} … {check ? linkTo(check.id) : null}
      </p>
    );
  }
  if (check.status !== 'done') {
    return (
      <div className="space-y-2">
        <p className="text-[13px] break-words text-muted">
          {check.status === 'cancelled' ? 'The scope check was cancelled.' : `The check failed: ${check.error ?? 'no reason was recorded.'}`}
          {spentAnything(check) ? ` ${costSentence(check)}` : ''} {linkTo(check.id)}
        </p>
        {button}
      </div>
    );
  }
  const numbers = numbersSentence(check.measurement);
  const byHand = youWords(check.measurement);
  const warning = scopeWarning(check);
  if (warning) {
    return (
      <Callout tone="warn" title={warning.title}>
        {ownWriter ? <p className="mb-1">{OWN_WRITER}</p> : null}
        {onlyCommented ? <p className="mb-1">{ABOUT_ALL_POSTS}</p> : null}
        <p className="break-words">
          <TriangleAlert className="mr-1 inline h-4 w-4" aria-hidden />
          {warning.unusual} {numbers} {byHand}
        </p>
        <p className="mt-1">
          {warning.tryThis} {costSentence(check)} {linkTo(check.id)}
        </p>
      </Callout>
    );
  }
  const [posts, there] = check.toRead ? toReadWords(check.toRead) : [];
  const line = (
    <p className="text-[13px] break-words text-muted">
      {resultSentence(check.measurement, check.about)}{' '}
      {posts ? (
        <>
          {posts}
          <a className="text-accent underline" href={`#/scope-check/${check.id}?posts`}>
            {there}
          </a>
          .{' '}
        </>
      ) : null}
      {numbers} {byHand ? `${byHand} ` : ''}
      {ownWriter ? `${OWN_WRITER} ` : ''}
      {onlyCommented ? `${ABOUT_ALL_POSTS} ` : ''}
      {costSentence(check)} {linkTo(check.id)}
    </p>
  );
  // One whose second model couldn’t be asked can be made again: that is said right above the button.
  return button ? (
    <div className="space-y-2">
      {line}
      <p className="text-[13px] break-words text-muted">{readingSentence(check.reading)}</p>
      {button}
    </div>
  ) : (
    line
  );
}

export function ResultCheck({ of, id, onlyCommented }: { of: Of; id: string; onlyCommented?: boolean }) {
  const [linked, setLinked] = useState<LinkedCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Why it isn't known what the check says. */
  const [failure, setFailure] = useState<Error | null>(null);
  const { ask } = useFollow(
    () => {
      // What is shown is about another result: it goes before the first question.
      setLinked(null);
      setFailure(null);
      return {
        read: () => scopeApi.linked(of, id),
        show: (r) => {
          setLinked(r);
          return r.known && !r.why && (!r.check || r.check.status === 'running');
        },
        // A check that can't be read leaves the result as it is.
        fail: setFailure,
        every: POLL_MS,
      };
    },
    [of, id],
  );
  if (!linked) {
    if (!failure) return null;
    return (
      <p role="status" className="text-[13px] text-muted">
        The scope check couldn’t be loaded.{asksAgain(failure) ? ` ${TRYING}` : ''}
      </p>
    );
  }
  const start = () => {
    setBusy(true);
    setError(null);
    scopeApi
      .startDigest(id)
      // The button, unlike the clock, says why the check couldn't be read.
      .then(() => ask((err) => setError(err.message)))
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false));
  };
  return <ResultCheckView of={of} linked={linked} onlyCommented={onlyCommented} busy={busy} error={error} onStart={start} />;
}
